<script setup lang="ts">
import { announce, MbButton, MbDialog, MbIcon, MbMenuButton } from '@meadowboard/ui';
import { computed, nextTick, ref, useId } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { useEngine, useRecords, type Project, type Status } from '../workspace/index.ts';
import StatusDialog from './StatusDialog.vue';
import StatusGlyph from './StatusGlyph.vue';
import { statusName } from './status-name.ts';

const props = defineProps<{ project: Project; readOnly: boolean }>();
const i18n = useI18n();
const { t } = i18n;
const engine = useEngine();

const allStatuses = useRecords<Status>('status');
const statuses = computed(() =>
  allStatuses.value
    .filter((s) => s.project_id === props.project.id)
    .toSorted((a, b) => a.position - b.position),
);

const section = ref<HTMLElement>();
const headingId = useId();
const editing = ref(false);
const editingStatus = ref<Status>();
const deleting = ref<Status>();
const replacement = ref('');
const replacementId = useId();
const confirmingDelete = computed({
  get: () => deleting.value !== undefined,
  set: (open) => {
    if (!open) deleting.value = undefined;
  },
});

/** Every project keeps at least one status in each category. */
const lastInCategory = (status: Status) =>
  !statuses.value.some((s) => s.id !== status.id && s.category === status.category);

/** A default status is named after its category; writing the category again would repeat it. */
const showCategory = (status: Status) =>
  statusName(i18n, status) !== t(`statusCategory.${status.category}`);

const replacements = computed(() => statuses.value.filter((s) => s.id !== deleting.value?.id));

function actions(status: Status) {
  const index = statuses.value.indexOf(status);
  return [
    { id: 'edit', label: t('settings.statuses.action.edit') },
    ...(index > 0 ? [{ id: 'up', label: t('settings.statuses.action.up') }] : []),
    ...(index < statuses.value.length - 1
      ? [{ id: 'down', label: t('settings.statuses.action.down') }]
      : []),
    ...(lastInCategory(status)
      ? []
      : [
          {
            id: 'delete',
            label: t('settings.statuses.action.delete'),
            icon: 'trash' as const,
            danger: true,
          },
        ]),
  ];
}

function focusActions(status: Status) {
  section.value
    ?.querySelector<HTMLElement>(
      `[data-status-id="${CSS.escape(status.id)}"] [aria-haspopup="menu"]`,
    )
    ?.focus();
}

async function act(status: Status, action: string) {
  const index = statuses.value.indexOf(status);
  if (action === 'edit') {
    editingStatus.value = status;
    editing.value = true;
  } else if (action === 'up' || action === 'down') {
    // Up: after the status two places above, or first. Down: after the next one.
    const anchor =
      action === 'up' ? (statuses.value[index - 2]?.id ?? null) : statuses.value[index + 1]?.id;
    if (anchor === undefined) return;
    await engine.mutate('updateStatus', {
      status_id: status.id,
      fields: { after_status_id: anchor },
    });
    await nextTick();
    announce(
      t('settings.statuses.moved', {
        name: statusName(i18n, status),
        position: statuses.value.findIndex((s) => s.id === status.id) + 1,
        count: statuses.value.length,
      }),
    );
    focusActions(status);
  } else if (action === 'delete') {
    deleting.value = status;
    replacement.value =
      statuses.value.find((s) => s.id !== status.id && s.category === status.category)?.id ?? '';
  }
}

async function deleteStatus() {
  const status = deleting.value;
  if (!status) return;
  const index = statuses.value.indexOf(status);
  const name = statusName(i18n, status);
  deleting.value = undefined;
  await engine.mutate('deleteStatus', {
    status_id: status.id,
    replacement_status_id: replacement.value,
  });
  announce(t('settings.statuses.deleted', { name }));
  await nextTick();
  const buttons = section.value?.querySelectorAll<HTMLElement>('[aria-haspopup="menu"]');
  buttons?.[Math.min(index, buttons.length - 1)]?.focus();
}
</script>

<template>
  <section ref="section" class="statuses" :aria-labelledby="headingId">
    <div class="section-head">
      <h2 :id="headingId">{{ t('settings.statuses.heading') }}</h2>
      <MbButton
        v-if="!readOnly"
        variant="secondary"
        data-status-new
        @click="
          editingStatus = undefined;
          editing = true;
        "
        >{{ t('settings.statuses.new') }}</MbButton
      >
    </div>
    <p class="help">{{ t('settings.statuses.help') }}</p>
    <ol class="list">
      <li v-for="status in statuses" :key="status.id" class="status" :data-status-id="status.id">
        <span class="name">
          <StatusGlyph :category="status.category" class="glyph" />
          {{ statusName(i18n, status) }}
          <span v-if="showCategory(status)" class="category">{{
            t(`statusCategory.${status.category}`)
          }}</span>
          <template v-if="status.wip_limit != null">
            {{ ' '
            }}<span class="category">{{
              t('settings.statuses.limit', { limit: status.wip_limit })
            }}</span>
          </template>
        </span>
        <MbMenuButton
          v-if="!readOnly"
          :items="actions(status)"
          variant="quiet"
          align="end"
          @select="act(status, $event)"
        >
          <MbIcon name="more" />
          <span class="mb-visually-hidden">{{
            t('settings.statuses.actionsLabel', { name: statusName(i18n, status) })
          }}</span>
        </MbMenuButton>
      </li>
    </ol>
    <StatusDialog
      v-model:open="editing"
      :project="project"
      :status="editingStatus"
      :statuses="statuses"
    />
    <MbDialog
      v-model:open="confirmingDelete"
      :title="
        t('settings.statuses.deleteTitle', { name: deleting ? statusName(i18n, deleting) : '' })
      "
      :description="t('settings.statuses.deleteDescription')"
      :close-label="t('settings.statuses.deleteClose')"
    >
      <div class="field">
        <label :for="replacementId">{{ t('settings.statuses.replacement') }}</label>
        <select :id="replacementId" v-model="replacement" autofocus>
          <option v-for="option in replacements" :key="option.id" :value="option.id">
            {{ statusName(i18n, option) }}
          </option>
        </select>
      </div>
      <template #actions>
        <MbButton variant="secondary" @click="deleting = undefined">{{
          t('settings.statuses.deleteCancel')
        }}</MbButton>
        <MbButton variant="danger" @click="deleteStatus">{{
          t('settings.statuses.deleteConfirm')
        }}</MbButton>
      </template>
    </MbDialog>
  </section>
</template>

<style scoped>
.section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-3);
  margin-block-end: var(--mb-space-2);
}

.section-head h2 {
  margin: 0;
}

.help {
  max-inline-size: 40rem;
  margin-block: 0 var(--mb-space-3);
  color: var(--mb-color-text-muted);
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
  border-block-start: 1px solid var(--mb-color-hairline);
}

.status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-3);
  padding-block: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.name {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--mb-space-2);
  min-inline-size: 0;
  overflow-wrap: anywhere;
  font-weight: 600;
}

.glyph {
  align-self: center;
}

.category {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  font-weight: normal;
}

.field {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
}

.field label {
  font-weight: 600;
}

.field select {
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: var(--mb-control-md);
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-bg);
  color: var(--mb-color-text);
  font: inherit;
}
</style>
