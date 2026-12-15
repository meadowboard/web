<script setup lang="ts">
import {
  announce,
  MbButton,
  MbDialog,
  MbIcon,
  MbMenuButton,
  MbSwitch,
  toast,
} from '@meadowboard/ui';
import { computed, onBeforeUnmount, ref } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import { getConfig, type Automation, type WorkspaceConfig } from '../connection/config.ts';
import { canApplyChanges, useMe } from '../connection/me.ts';
import { submitMutation } from '../connection/mutation.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { usePageTitle } from '../page-title.ts';
import { ago } from '../changes/when.ts';
import NotFoundView from '../views/NotFoundView.vue';
import SettingsLayout from '../views/SettingsLayout.vue';
import StatusGlyph from '../views/StatusGlyph.vue';
import { useRecords, useServerEvents, type Actor } from '../workspace/index.ts';
import AutomationDialog from './AutomationDialog.vue';
import { describeAutomation, failedActionName } from './automation-words.ts';
import type { Named, WordsContext } from './words-context.ts';
import EmptyState from '../views/EmptyState.vue';

/**
 * The workspace's automations, grouped by scope, each said as one sentence. Owners and admins
 * create, edit and delete them; members read them; guests get the not-found page.
 */
const i18n = useI18n();
const { t } = i18n;
usePageTitle(() => t('automations.heading'));
const account = useAccount();
const me = useMe();
const route = useRoute();
const actors = useRecords<Actor>('actor');

const config = ref<WorkspaceConfig>();
const failed = ref(false);
async function load() {
  const answer = await getConfig();
  if (answer.kind === 'ok') {
    config.value = answer.value;
    failed.value = false;
  } else if (!config.value) failed.value = true;
}
// Without a server there are no automations to load.
if (account) void load();
useServerEvents('automation.', () => void load());
function onFocus() {
  if (account) void load();
}
window.addEventListener('focus', onFocus);
onBeforeUnmount(() => window.removeEventListener('focus', onFocus));

function named(entity: Record<string, unknown> | undefined): Named | undefined {
  if (!entity) return undefined;
  const key = entity.name_key;
  const name =
    typeof entity.name === 'string' && entity.name
      ? entity.name
      : typeof key === 'string' && i18n.has(key)
        ? t(key)
        : undefined;
  if (name === undefined) return undefined;
  return {
    name,
    color: typeof entity.color === 'string' ? entity.color : undefined,
    category: typeof entity.category === 'string' ? entity.category : undefined,
  };
}

const context = computed<WordsContext>(() => {
  const c = config.value;
  const index = (pick: (p: WorkspaceConfig['projects'][number]) => Record<string, unknown>[]) =>
    new Map((c?.projects ?? []).flatMap(pick).map((e) => [e.id as string, e]));
  const statuses = index((p) => p.statuses);
  const labels = index((p) => p.labels);
  const cycles = index((p) => p.cycles);
  const releases = index((p) => p.releases);
  const projects = index((p) => [p.project]);
  const byActor = new Map(actors.value.map((a) => [a.id, a.display_name]));
  const fields = new Map((c?.fields ?? []).map((f) => [f.key, f]));
  return {
    t: (key, values) => i18n.t(key, values),
    list: (items, options) => i18n.list(items, options),
    date: (value) => {
      const [y, m, d] = value.split('-').map(Number);
      if (!y || !m || !d) return value;
      return i18n.d(Date.UTC(y, m - 1, d), { dateStyle: 'medium', timeZone: 'UTC' });
    },
    status: (id) => named(statuses.get(id)),
    label: (id) => named(labels.get(id)),
    cycle: (id) => named(cycles.get(id)),
    release: (id) => named(releases.get(id)),
    project: (id) => named(projects.get(id)),
    actor: (id) => byActor.get(id),
    field: (key) => fields.get(key),
  };
});

interface Section {
  id: string;
  title: string;
  /** The project's name is workspace data, not translated. */
  data: boolean;
  automations: Automation[];
}

const onlyProject = computed(() => {
  const key = route.query.project;
  if (typeof key !== 'string' || !config.value) return undefined;
  return config.value.projects.find((p) => p.project.key === key)?.project;
});

const sections = computed<Section[]>(() => {
  const c = config.value;
  if (!c) return [];
  const byScope = new Map<string | null, Automation[]>();
  for (const automation of c.automations) {
    const list = byScope.get(automation.project_id) ?? [];
    list.push(automation);
    byScope.set(automation.project_id, list);
  }
  const out: Section[] = [];
  const workspace = byScope.get(null);
  if (workspace && !onlyProject.value)
    out.push({
      id: 'workspace',
      title: t('automations.scope.workspace'),
      data: false,
      automations: workspace,
    });
  for (const { project } of c.projects) {
    if (onlyProject.value && project.id !== onlyProject.value.id) continue;
    const list = byScope.get(project.id);
    if (list)
      out.push({
        id: project.id,
        title: named(project)?.name ?? t('automations.value.unknown'),
        data: true,
        automations: list,
      });
  }
  return out;
});

const describe = (automation: Automation) => describeAutomation(automation, context.value);
const runsFor = (automation: Automation) =>
  context.value.actor(automation.run_as_actor_id) ?? t('automations.value.unknown');
const when = (iso: string) => ago(iso, formattingLocale(i18n.locale.value));

function reason(key: string) {
  return i18n.has(`reason.${key}`) ? t(`reason.${key}`) : t('automations.failure.unknown', { key });
}
function failedStep(automation: Automation) {
  const index = automation.last_failure?.action ?? null;
  const action = failedActionName(automation, index, context.value);
  return index === null || !action
    ? ''
    : t('automations.failure.step', { step: index + 1, action });
}
const json = (value: unknown) => JSON.stringify(value, null, 2);

const canEdit = computed(() => canApplyChanges(me.value));
const editing = ref<Automation>();
const dialogOpen = ref(false);
function newAutomation() {
  editing.value = undefined;
  dialogOpen.value = true;
}
function onSaved(name: string) {
  announce(t(editing.value ? 'automations.saved' : 'automations.created', { name }));
  void load();
}
const myId = computed(() => me.value?.actor.id);
const menu = (automation: Automation) => [
  { id: 'edit', label: t('automations.menu.edit') },
  ...(automation.run_as_actor_id !== myId.value
    ? [{ id: 'runAsMe', label: t('automations.menu.runAsMe') }]
    : []),
  { id: 'delete', label: t('automations.menu.delete') },
];

/** Switches waiting for the server, by automation id, with the state asked for. */
const switching = ref(new Map<string, boolean>());
const enabledOf = (automation: Automation) =>
  switching.value.get(automation.id) ?? automation.enabled;

function failedText(answer: Awaited<ReturnType<typeof submitMutation>>, fallback: string) {
  const reason = answer.kind === 'rejected' || answer.kind === 'conflict' ? answer.reasonKey : '';
  return (
    (answer.kind === 'rejected' && answer.title) ||
    (i18n.has(`reason.${reason}`) ? t(`reason.${reason}`) : t(fallback))
  );
}

/**
 * Every applied update makes the rule run for whoever applied it, so changing someone else's
 * rule says so.
 */
async function update(automation: Automation, fields: { enabled?: boolean }) {
  if (switching.value.has(automation.id)) return;
  const takesOver = automation.run_as_actor_id !== myId.value;
  if (fields.enabled !== undefined) switching.value.set(automation.id, fields.enabled);
  const answer = await submitMutation('updateAutomation', {
    automation_id: automation.id,
    fields,
  });
  switching.value.delete(automation.id);
  if (answer.kind === 'applied' || answer.kind === 'proposed') {
    if (fields.enabled !== undefined) automation.enabled = fields.enabled;
    if (takesOver && myId.value) automation.run_as_actor_id = myId.value;
    if (fields.enabled) automation.disabled_reason = null;
    const key =
      fields.enabled === undefined
        ? 'automations.tookOver'
        : fields.enabled
          ? takesOver
            ? 'automations.turnedOnTakenOver'
            : 'automations.turnedOn'
          : takesOver
            ? 'automations.turnedOffTakenOver'
            : 'automations.turnedOff';
    announce(t(key, { name: automation.name }));
    void load();
    return;
  }
  toast(failedText(answer, 'automations.updateFailed'), { kind: 'error' });
}
const toggle = (automation: Automation, enabled: boolean) => void update(automation, { enabled });
const deleting = ref<Automation>();
const deleteOpen = ref(false);
const deleteBusy = ref(false);
function onMenu(automation: Automation, action: string) {
  if (action === 'edit') {
    editing.value = automation;
    dialogOpen.value = true;
  } else if (action === 'runAsMe') {
    void update(automation, {});
  } else if (action === 'delete') {
    deleting.value = automation;
    deleteOpen.value = true;
  }
}
async function confirmDelete() {
  const automation = deleting.value;
  if (!automation) return;
  deleteBusy.value = true;
  const answer = await submitMutation('deleteAutomation', { automation_id: automation.id });
  deleteBusy.value = false;
  deleteOpen.value = false;
  if (answer.kind === 'applied' || answer.kind === 'proposed') {
    toast(t('automations.deleted', { name: automation.name }));
    void load();
    return;
  }
  toast(failedText(answer, 'automations.deleteFailed'), { kind: 'error' });
}

/** New automations start in the project the page is narrowed to. */
const newScope = computed(() => onlyProject.value?.id ?? null);
</script>

<template>
  <NotFoundView v-if="me?.role === 'guest'" />
  <SettingsLayout v-else :show-nav="Boolean(account)">
    <div class="heading">
      <h1 tabindex="-1">{{ t('automations.heading') }}</h1>
      <MbButton v-if="canEdit && config" variant="primary" @click="newAutomation">{{
        t('automations.new')
      }}</MbButton>
    </div>
    <p class="intro">{{ t('automations.intro') }}</p>
    <p v-if="onlyProject" class="scope-link">
      <RouterLink :to="{ name: 'automations' }">{{ t('automations.scope.all') }}</RouterLink>
    </p>
    <p v-if="!account" class="hint">{{ t('automations.noServer') }}</p>
    <p v-else-if="failed" class="hint">{{ t('automations.loadFailed') }}</p>
    <p v-else-if="!config" class="hint" aria-busy="true">{{ t('automations.loading') }}</p>
    <EmptyState v-else-if="sections.length === 0" :heading="t('automations.empty.title')">{{
      t('automations.empty.example')
    }}</EmptyState>
    <section
      v-for="section in sections"
      v-else
      :key="section.id"
      class="scope"
      :aria-labelledby="`scope-${section.id}`"
    >
      <h2 :id="`scope-${section.id}`" :translate="section.data ? 'no' : undefined">
        {{ section.title }}
      </h2>
      <ul class="rules">
        <li
          v-for="automation in section.automations"
          :key="automation.id"
          class="rule"
          :class="{ failing: automation.disabled_reason === 'failing' }"
        >
          <div class="top">
            <h3 class="name" translate="no">{{ automation.name }}</h3>
            <MbSwitch
              v-if="canEdit"
              class="state"
              :model-value="enabledOf(automation)"
              :label="automation.name"
              label-hidden
              :state-labels="{ on: t('automations.state.on'), off: t('automations.state.off') }"
              @update:model-value="toggle(automation, $event)"
            />
            <span v-else class="state" :class="{ on: automation.enabled }">{{
              t(automation.enabled ? 'automations.state.on' : 'automations.state.off')
            }}</span>
            <MbMenuButton
              v-if="canEdit"
              class="menu"
              variant="quiet"
              align="end"
              :items="menu(automation)"
              @select="onMenu(automation, $event)"
            >
              <MbIcon name="more" />
              <span class="mb-visually-hidden">{{
                t('automations.menu.label', { name: automation.name })
              }}</span>
            </MbMenuButton>
          </div>
          <p class="sentence">
            <template v-for="(part, index) in describe(automation).sentence" :key="index">
              <span
                v-if="part.kind === 'chip'"
                class="chip"
                :class="`chip--${part.chip}`"
                translate="no"
                ><StatusGlyph v-if="part.category" :category="part.category" />{{ part.text }}</span
              ><template v-else>{{ part.text }}</template>
            </template>
          </p>
          <details v-if="describe(automation).customFilter" class="custom">
            <summary>{{ t('automations.custom.show') }}</summary>
            <pre translate="no">{{ json(automation.trigger.filter) }}</pre>
          </details>
          <p class="runs-for">{{ t('automations.runsFor', { actor: runsFor(automation) }) }}</p>
          <div v-if="automation.last_failure" class="failure">
            <p v-if="automation.disabled_reason === 'failing'" class="turned-off">
              {{ t('automations.failure.turnedOff') }}
            </p>
            <p>
              {{
                t('automations.failure.last', {
                  reason: reason(automation.last_failure.reason_key),
                })
              }}
              {{ failedStep(automation) }}
              <time :datetime="automation.last_failure.at">{{
                when(automation.last_failure.at)
              }}</time>
            </p>
            <MbButton
              v-if="canEdit && automation.disabled_reason === 'failing' && !automation.enabled"
              variant="secondary"
              size="sm"
              class="turn-on"
              @click="toggle(automation, true)"
              >{{ t('automations.failure.turnOn')
              }}<span class="mb-visually-hidden" translate="no">{{
                ` ${automation.name}`
              }}</span></MbButton
            >
          </div>
        </li>
      </ul>
    </section>
    <AutomationDialog
      v-if="config && canEdit"
      v-model:open="dialogOpen"
      :config="config"
      :context="context"
      :automation="editing"
      :project-id="newScope"
      @saved="onSaved"
    />
    <MbDialog
      v-if="canEdit"
      v-model:open="deleteOpen"
      :title="t('automations.delete.title', { name: deleting?.name ?? '' })"
      :description="t('automations.delete.body')"
      :close-label="t('automations.delete.cancel')"
    >
      <template #actions>
        <MbButton variant="secondary" autofocus @click="deleteOpen = false">{{
          t('automations.delete.cancel')
        }}</MbButton>
        <MbButton variant="danger" :busy="deleteBusy" @click="confirmDelete">{{
          t('automations.delete.confirm')
        }}</MbButton>
      </template>
    </MbDialog>
  </SettingsLayout>
</template>

<style scoped>
.heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-3);
  max-inline-size: 48rem;
}

.heading h1 {
  margin: 0;
}

.intro {
  max-inline-size: 44rem;
  margin-block: var(--mb-space-2) var(--mb-space-6);
  color: var(--mb-color-text-muted);
}

.hint {
  color: var(--mb-color-text-muted);
}

.scope-link {
  margin-block: calc(-1 * var(--mb-space-4)) var(--mb-space-6);
}

.scope + .scope {
  margin-block-start: var(--mb-space-8);
}

.scope h2 {
  margin: 0 0 var(--mb-space-3);
  font-size: var(--mb-font-size-md);
}

.rules {
  display: grid;
  max-inline-size: 48rem;
  margin: 0;
  padding: 0;
  border-block-start: 1px solid var(--mb-color-hairline);
  list-style: none;
}

.rule {
  min-block-size: 3.25rem;
  padding: var(--mb-space-3) var(--mb-space-3);
  border-block-end: 1px solid var(--mb-color-hairline);
  border-inline-start: 3px solid transparent;
}

.rule.failing {
  border-inline-start-color: var(--mb-color-danger);
}

.top {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--mb-space-1) var(--mb-space-3);
}

.name {
  margin: 0;
  font-size: var(--mb-font-size-base);
  font-weight: 500;
  overflow-wrap: anywhere;
}

.menu {
  margin-inline-start: var(--mb-space-1);
}

.state {
  margin-inline-start: auto;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.state.on {
  color: var(--mb-color-text);
  font-weight: 600;
}

.sentence {
  margin: var(--mb-space-1) 0 0;
  line-height: 1.9;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
  padding: 0 var(--mb-space-2);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-pill);
  background: var(--mb-color-surface);
  font-size: var(--mb-font-size-sm);
  font-weight: 550;
  line-height: 1.5;
  vertical-align: baseline;
}

.chip--unknown {
  color: var(--mb-color-text-muted);
  font-style: italic;
}

.chip :deep(.status-glyph) {
  inline-size: 0.875rem;
  block-size: 0.875rem;
}

.custom {
  margin-block-start: var(--mb-space-2);
  font-size: var(--mb-font-size-sm);
}

.custom pre {
  overflow-x: auto;
  padding: var(--mb-space-2);
  border-radius: var(--mb-radius-sm);
  background: var(--mb-color-sunken);
}

.runs-for {
  margin: var(--mb-space-1) 0 0;
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
}

.failure {
  margin-block-start: var(--mb-space-2);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.failure p {
  margin: 0;
}

.turn-on {
  margin-block-start: var(--mb-space-2);
}

.turned-off {
  color: var(--mb-color-danger);
  font-weight: 600;
}
</style>
