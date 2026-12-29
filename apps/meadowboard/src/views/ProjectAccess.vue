<script setup lang="ts">
import { announce, MbButton } from '@meadowboard/ui';
import { computed, nextTick, onMounted, ref, useId, watch } from 'vue';
import { useAccount } from '../connection/account.ts';
import {
  listProjectMembers,
  submitProjectMember,
  type ProjectMember,
} from '../connection/project-members.ts';
import { useI18n } from '../i18n/index.ts';
import { useEngine, useRecords, type Actor, type Project } from '../workspace/index.ts';
import { isKnownKind } from './actors.ts';

const props = defineProps<{ project: Project; readOnly?: boolean }>();
const { t, locale } = useI18n();
const engine = useEngine();
const account = useAccount();
const id = useId();

const VISIBILITIES = ['workspace', 'private', 'public'] as const;
type Visibility = (typeof VISIBILITIES)[number];
const visibility = computed<Visibility>(() => props.project.visibility ?? 'workspace');

async function setVisibility(value: Visibility) {
  if (value === visibility.value) return;
  await engine.mutate('updateProject', {
    project_id: props.project.id,
    fields: { visibility: value },
  });
  announce(t(`settings.access.visibilitySet.${value}`, { project: props.project.name }));
}

// Members live on the server only, so they need a signed-in account and a connection.
const members = ref<ProjectMember[] | undefined>();
const loadFailed = ref(false);
const problem = ref<string>();
const busy = ref(false);

const collator = computed(() => new Intl.Collator(locale.value));
const sortedMembers = computed(() =>
  (members.value ?? []).toSorted((a, b) => collator.value.compare(a.display_name, b.display_name)),
);

async function load() {
  const result = await listProjectMembers(props.project.id);
  loadFailed.value = !Array.isArray(result);
  members.value = Array.isArray(result) ? result : undefined;
}
onMounted(() => {
  if (account) void load();
});
// Making a project private adds whoever made it a member; show them once it has synced.
watch(visibility, () => {
  if (account) void load();
});

const actors = useRecords<Actor>('actor');
const candidates = computed(() => {
  const taken = new Set((members.value ?? []).map((m) => m.id));
  return actors.value
    .filter((actor) => isKnownKind(actor.kind) && !actor.erased && !taken.has(actor.id))
    .toSorted((a, b) => collator.value.compare(a.display_name, b.display_name));
});
const adding = ref('');

const REASONS: Record<string, string> = {
  'project.last_member': 'settings.access.error.lastMember',
  'permission.denied': 'settings.access.error.permission',
  'actor.not_found': 'settings.access.error.gone',
  'problem.unreachable': 'settings.access.error.unreachable',
};

async function add() {
  const actor = candidates.value.find((a) => a.id === adding.value);
  if (!actor || busy.value) return;
  problem.value = undefined;
  busy.value = true;
  const result = await submitProjectMember('addProjectMember', props.project.id, actor.id);
  busy.value = false;
  if (result.kind === 'rejected') {
    problem.value = t(REASONS[result.reasonKey] ?? 'settings.access.error.failed');
    return;
  }
  adding.value = '';
  announce(t('settings.access.added', { name: actor.display_name, project: props.project.name }));
  await load();
}

const list = ref<HTMLElement>();
const addSelect = ref<HTMLSelectElement>();

async function remove(member: ProjectMember) {
  if (busy.value) return;
  problem.value = undefined;
  busy.value = true;
  const index = sortedMembers.value.findIndex((m) => m.id === member.id);
  const result = await submitProjectMember('removeProjectMember', props.project.id, member.id);
  busy.value = false;
  if (result.kind === 'rejected') {
    problem.value = t(REASONS[result.reasonKey] ?? 'settings.access.error.failed');
    return;
  }
  announce(
    t('settings.access.removed', { name: member.display_name, project: props.project.name }),
  );
  await load();
  // Focus the next member's Remove button, or the member picker when none is left.
  await nextTick();
  const buttons = list.value?.querySelectorAll<HTMLElement>('button');
  const target = buttons?.[Math.min(index, buttons.length - 1)];
  (target ?? addSelect.value)?.focus();
}
</script>

<template>
  <section class="access" :aria-labelledby="`${id}-heading`">
    <h2 :id="`${id}-heading`">{{ t('settings.access.heading') }}</h2>
    <fieldset class="visibility" :disabled="readOnly">
      <legend>{{ t('settings.access.visibility') }}</legend>
      <div v-for="value in VISIBILITIES" :key="value" class="choice">
        <input
          :id="`${id}-${value}`"
          type="radio"
          :name="`${id}-visibility`"
          :value="value"
          :checked="visibility === value"
          :aria-describedby="`${id}-${value}-help`"
          @change="setVisibility(value)"
        />
        <div>
          <label :for="`${id}-${value}`">{{ t(`settings.access.option.${value}`) }}</label>
          <p :id="`${id}-${value}-help`" class="help">
            {{ t(`settings.access.optionHelp.${value}`) }}
          </p>
        </div>
      </div>
    </fieldset>

    <template v-if="account">
      <h3 :id="`${id}-members`">{{ t('settings.access.members') }}</h3>
      <p class="help">{{ t('settings.access.membersHelp') }}</p>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <p v-if="loadFailed" class="note">{{ t('settings.access.loadFailed') }}</p>
      <template v-else-if="members">
        <p v-if="sortedMembers.length === 0" class="note">{{ t('settings.access.noMembers') }}</p>
        <ul v-else ref="list" class="list" :aria-labelledby="`${id}-members`">
          <li v-for="member in sortedMembers" :key="member.id" class="member">
            <span class="name">
              {{ member.display_name }}
              <span v-if="member.kind !== 'human' && isKnownKind(member.kind)" class="kind">{{
                t(`settings.access.kind.${member.kind}`)
              }}</span>
            </span>
            <MbButton v-if="!readOnly" variant="secondary" :disabled="busy" @click="remove(member)">
              {{ t('settings.access.remove') }}
              <span class="mb-visually-hidden">{{ member.display_name }}</span>
            </MbButton>
          </li>
        </ul>
        <form v-if="!readOnly && candidates.length > 0" class="add" @submit.prevent="add">
          <label :for="`${id}-add`">{{ t('settings.access.addLabel') }}</label>
          <select :id="`${id}-add`" ref="addSelect" v-model="adding" data-project-member-add>
            <option value="" disabled>{{ t('settings.access.choose') }}</option>
            <option v-for="actor in candidates" :key="actor.id" :value="actor.id">
              {{
                actor.kind === 'human'
                  ? actor.display_name
                  : t('settings.access.actorOption', {
                      name: actor.display_name,
                      kind: t(`settings.access.kind.${actor.kind}`),
                    })
              }}
            </option>
          </select>
          <MbButton type="submit" variant="secondary" :disabled="busy || !adding">{{
            t('settings.access.add')
          }}</MbButton>
        </form>
      </template>
    </template>
  </section>
</template>

<style scoped>
.access h2 {
  margin-block: 0 var(--mb-space-3);
}

.access h3 {
  margin-block: var(--mb-space-5) var(--mb-space-1);
  font-size: var(--mb-font-size-md);
}

.visibility {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-2);
  max-inline-size: 40rem;
  margin: 0;
  padding: 0;
  border: 0;
}

.visibility legend {
  margin-block-end: var(--mb-space-2);
  padding: 0;
  font-weight: 600;
}

.choice {
  display: flex;
  align-items: flex-start;
  gap: var(--mb-space-2);
}

.choice input {
  flex: none;
  /* At least 24 by 24 px (WCAG 2.5.8): the label sits beside it, not around it. */
  inline-size: 1.5rem;
  block-size: 1.5rem;
  margin: 0;
  accent-color: var(--mb-color-accent);
}

.choice input:focus-visible,
.add select:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.choice label {
  font-weight: 600;
}

.help,
.note {
  max-inline-size: 40rem;
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.problem {
  max-inline-size: 40rem;
  margin-block: var(--mb-space-2) 0;
  padding-inline-start: var(--mb-space-3);
  border-inline-start: 3px solid var(--mb-color-danger);
}

.list {
  max-inline-size: 40rem;
  margin: var(--mb-space-3) 0 0;
  padding: 0;
  list-style: none;
  border-block-start: 1px solid var(--mb-color-border);
}

.member {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-3);
  padding-block: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-border);
}

.name {
  min-inline-size: 0;
  overflow-wrap: anywhere;
  font-weight: 600;
}

.kind {
  margin-inline-start: var(--mb-space-1);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  font-weight: normal;
}

.add {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
  margin-block-start: var(--mb-space-3);
}

.add label {
  font-weight: 600;
}

.add select {
  min-inline-size: 0;
  max-inline-size: 20rem;
}
</style>
