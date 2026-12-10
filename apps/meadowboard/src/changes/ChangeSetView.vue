<script setup lang="ts">
import {
  announce,
  MbButton,
  MbDialog,
  MbDiffList,
  MbIcon,
  MbMenuButton,
  toast,
  type DiffListLabels,
} from '@meadowboard/ui';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import {
  appliedPreview,
  applyChangeSet,
  discardChangeSet,
  findRevertOf,
  getChangeSet,
  previewChangeSet,
  revertChangeSet,
  updateChangeSet,
  type ChangeSet,
  type ChangeSetPreview,
} from '../connection/change-sets.ts';
import {
  getConfig,
  getConfigSchema,
  type ConfigSchema,
  type WorkspaceConfig,
} from '../connection/config.ts';
import { canApplyChanges, useMe } from '../connection/me.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import MarkdownView from '../markdown/MarkdownView.vue';
import { usePageTitle } from '../page-title.ts';
import NotFoundView from '../views/NotFoundView.vue';
import { useMarkSubjectRead } from '../views/inbox.ts';
import { useRecords, useServerEvents, type Actor, type Project } from '../workspace/index.ts';
import { listPlaybooks } from '../connection/playbooks.ts';
import { describeChangeSet } from './describe.ts';
import { stepOfEntry, stepsWithout } from './remove-step.ts';
import { ago } from './when.ts';
import { singleKeyShortcuts } from '../shortcuts/state.ts';
import { useDockedEnd } from '../docked-end.ts';

const props = defineProps<{ changeSetId: string }>();
useMarkSubjectRead(() => props.changeSetId);
const router = useRouter();
const projects = useRecords<Project>('project');

const i18n = useI18n();
const { t } = i18n;
const me = useMe();
const actors = useRecords<Actor>('actor');
const actorById = computed(() => new Map(actors.value.map((a) => [a.id, a])));

const set = ref<ChangeSet>();
const config = ref<WorkspaceConfig>();
const schema = ref<ConfigSchema>();
const notFound = ref(false);
const failed = ref(false);

usePageTitle(() => set.value?.title ?? t('changes.heading'));

const preview = ref<ChangeSetPreview>();
/** A preview request is in flight. */
const previewing = ref(false);
/** The workspace changed since the preview on screen. */
const stale = ref(false);
let previewRun = 0;

async function runPreview() {
  if (set.value?.status !== 'open') {
    preview.value = undefined;
    return;
  }
  const run = ++previewRun;
  previewing.value = true;
  const [answer, c] = await Promise.all([
    previewChangeSet(props.changeSetId, fetch, i18n.locale.value),
    getConfig(),
  ]);
  if (run !== previewRun) return;
  previewing.value = false;
  stale.value = false;
  if (c.kind === 'ok') config.value = c.value;
  // A failed preview keeps the last one; the steps alone still describe the set.
  if (answer.kind === 'ok') preview.value = answer.value;
}

async function load() {
  const [s, c, sc] = await Promise.all([
    getChangeSet(props.changeSetId),
    getConfig(),
    getConfigSchema(),
  ]);
  if (s.kind === 'problem') {
    notFound.value = s.reasonKey === 'change_set.not_found' || s.status === 404;
    failed.value = !notFound.value;
    return;
  }
  const changed = set.value?.version !== s.value.version || set.value?.status !== s.value.status;
  set.value = s.value;
  if (c.kind === 'ok') config.value = c.value;
  if (sc.kind === 'ok') schema.value = sc.value;
  if (changed || !preview.value) await runPreview();
}
watch(
  () => props.changeSetId,
  () => {
    set.value = undefined;
    preview.value = undefined;
    notFound.value = false;
    failed.value = false;
    void load();
  },
  { immediate: true },
);
useServerEvents(
  (event) => event.type.startsWith('change_set.') && event.subject.id === props.changeSetId,
  () => void load(),
);

/** Configuration events change what applying the set would do. */
const CONFIG_EVENTS = [
  'project.',
  'status.',
  'label.',
  'cycle.',
  'release.',
  'team.',
  'view.',
  'field.',
  'automation.',
  'settings.',
];
let staleTimer: ReturnType<typeof setTimeout> | undefined;
function previewWhenVisible() {
  if (document.visibilityState === 'visible') void runPreview();
}
useServerEvents(CONFIG_EVENTS, () => {
  if (set.value?.status !== 'open') return;
  notice.value = undefined;
  stale.value = true;
  clearTimeout(staleTimer);
  staleTimer = setTimeout(previewWhenVisible, 1000);
});
function onVisible() {
  if (stale.value && !previewing.value) previewWhenVisible();
}
document.addEventListener('visibilitychange', onVisible);
// The decision bar is sticky at the end of the viewport; focus scrolls to stop above it.
const decision = ref<HTMLElement>();
useDockedEnd(decision);

onBeforeUnmount(() => {
  clearTimeout(staleTimer);
  document.removeEventListener('visibilitychange', onVisible);
});

const name = (id: string | null | undefined) =>
  (id && actorById.value.get(id)?.display_name) || t('changes.someone');

const described = computed(() =>
  set.value
    ? describeChangeSet(
        set.value.steps,
        // An applied set can't be previewed: describe it from what it did.
        preview.value ?? appliedPreview(set.value),
        config.value,
        schema.value,
        {
          t: (key, values) => i18n.t(key, values),
          has: (key) => i18n.has(key),
          n: (value) => i18n.n(value),
          list: (items) => i18n.list(items),
          actorName: (id) => actorById.value.get(id)?.display_name,
          canApply: canApplyChanges(me.value),
          applied: set.value.status === 'applied',
          inverseSteps: set.value.inverse_steps,
        },
      )
    : undefined,
);

const labels = computed<DiffListLabels>(() => ({
  was: t('diff.was'),
  now: t('diff.now'),
  showDetails: (count) => t('diff.showDetails', { count }),
}));

const author = computed(() => actorById.value.get(set.value?.author_actor_id ?? ''));

const problemCount = computed(() => described.value?.problems.length ?? 0);
const canApply = computed(() => canApplyChanges(me.value));
const mine = computed(() => {
  const id = me.value?.actor.id;
  return Boolean(
    id && set.value && (set.value.author_actor_id === id || set.value.on_behalf_of_actor_id === id),
  );
});
const canDiscard = computed(() => set.value?.status === 'open' && (canApply.value || mine.value));
/** The preview on screen is current and every step can be applied. */
const ready = computed(
  () => Boolean(preview.value?.ok) && !previewing.value && !stale.value && !busy.value,
);
const busy = ref<'apply' | 'discard' | 'revert' | 'remove'>();
/** Says what happened to the last apply, when it did not go through. */
const notice = ref<string>();
const stateElement = ref<HTMLElement>();

const stateText = computed(() => {
  const s = set.value;
  if (!s) return '';
  if (s.status === 'applied' && notice.value) return notice.value;
  if (s.status === 'applied')
    return t('changes.state.applied', {
      actor: name(s.applied_by_actor_id),
      when: ago(s.applied_at ?? s.updated_at, formattingLocale(i18n.locale.value)),
    });
  if (s.status === 'discarded')
    return t('changes.state.discarded', {
      when: ago(s.updated_at, formattingLocale(i18n.locale.value)),
    });
  if (notice.value && !previewing.value) return notice.value;
  if (stale.value) return t('changes.state.stale');
  if (previewing.value) return t('changes.state.checking');
  if (!preview.value) return t('changes.state.unchecked');
  if (problemCount.value > 0) return t('changes.state.problems', { count: problemCount.value });
  return canApplyChanges(me.value) ? t('changes.state.checked') : t('changes.state.member');
});

const entryDomId = (id: string) => `change-${id}`;
function focusEntry(id: string) {
  document.getElementById(entryDomId(id))?.focus();
}

async function focusState() {
  await nextTick();
  stateElement.value?.focus();
}

/** Steps that can't be undone or that move items, for the confirmation. */
const risks = computed(() => {
  const entries = described.value?.sections.flatMap((s) => s.groups.flatMap((g) => g.entries));
  return (preview.value?.steps ?? []).flatMap((step) => {
    const title =
      entries?.find((e) => e.id === `${step.index}` || e.id.startsWith(`${step.index}.`))?.title ??
      step.name;
    return [
      ...(step.items_affected > 0
        ? [t('changes.confirm.moves', { title, count: step.items_affected })]
        : []),
      ...(step.irreversible ? [t('changes.confirm.irreversible', { title })] : []),
    ];
  });
});
const confirmingApply = ref(false);
const confirmingDiscard = ref(false);

/**
 * Single-key shortcuts on the page: J and K move between changes, R checks again, and A and D
 * apply and discard. A key pressed by accident must not change the workspace, so A and D
 * always ask first.
 */
function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if (!singleKeyShortcuts.value) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest('input, textarea, select, [contenteditable], dialog, [role="dialog"]'))
    return;
  if (confirmingApply.value || confirmingDiscard.value) return;
  const s = set.value;
  if (!s) return;
  const key = event.key.toLowerCase();
  if (key === 'j' || key === 'k') {
    const subjects = [...document.querySelectorAll<HTMLElement>('.change-set .subject')];
    if (subjects.length === 0) return;
    const current = subjects.findIndex((el) =>
      el.closest('.mb-diff__entry')?.contains(document.activeElement),
    );
    const next =
      current === -1
        ? key === 'j'
          ? 0
          : subjects.length - 1
        : Math.max(0, Math.min(subjects.length - 1, current + (key === 'j' ? 1 : -1)));
    event.preventDefault();
    subjects[next]!.focus();
  } else if (key === 'r' && s.status === 'open' && !previewing.value) {
    event.preventDefault();
    void runPreview();
  } else if (key === 'a' && s.status === 'open' && canApply.value && ready.value) {
    event.preventDefault();
    confirmingApply.value = true;
  } else if (key === 'd' && canDiscard.value && !busy.value) {
    event.preventDefault();
    confirmingDiscard.value = true;
  }
}
onMounted(() => document.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown));

function requestApply() {
  if (!ready.value) return;
  if (risks.value.length > 0) confirmingApply.value = true;
  else void apply();
}

async function apply() {
  confirmingApply.value = false;
  const s = set.value;
  const checked = preview.value;
  if (!s || !checked) return;
  const count = described.value?.count ?? s.steps.length;
  notice.value = undefined;
  busy.value = 'apply';
  const answer = await applyChangeSet(s.id, checked.config_version);
  busy.value = undefined;
  if (answer.kind === 'applied' || answer.kind === 'proposed') {
    await load();
    toast(t('changes.applied', { count }), {
      action: { label: t('changes.action.revert'), run: () => revert() },
    });
    await focusState();
    return;
  }
  const reason = answer.kind === 'rejected' ? answer.reasonKey : undefined;
  if (answer.kind === 'conflict' || reason === 'change_set.step_failed') {
    notice.value = t('changes.conflict');
    announce(notice.value, { politeness: 'assertive' });
    await runPreview();
    await focusState();
    return;
  }
  if (reason === 'change_set.not_open') {
    await load();
    await focusState();
    return;
  }
  notice.value =
    reason === 'change_set.author_not_allowed'
      ? t('changes.authorNotAllowed', { author: name(s.author_actor_id) })
      : t('changes.applyFailed', {
          reason:
            (answer.kind === 'rejected' && answer.title) ||
            (reason && i18n.has(`reason.${reason}`)
              ? t(`reason.${reason}`)
              : t('reason.unknown', { key: reason ?? '' })),
        });
  announce(notice.value, { politeness: 'assertive' });
  await focusState();
}

/** Drafts a change set that undoes this one, and opens it. */
async function revert() {
  const s = set.value;
  if (!s || busy.value) return;
  notice.value = undefined;
  busy.value = 'revert';
  const { id, answer } = await revertChangeSet(s.id, t('changes.revert.title', { title: s.title }));
  busy.value = undefined;
  if (answer.kind === 'applied' || answer.kind === 'proposed') {
    await router.push({ name: 'change-set', params: { changeSetId: id } });
    return;
  }
  const reason = answer.kind === 'rejected' ? answer.reasonKey : undefined;
  notice.value =
    reason === 'change_set.nothing_to_revert'
      ? t('changes.revert.nothing')
      : t('changes.revert.failed', {
          reason:
            (answer.kind === 'rejected' && answer.title) ||
            (reason && i18n.has(`reason.${reason}`)
              ? t(`reason.${reason}`)
              : t('reason.unknown', { key: reason ?? '' })),
        });
  announce(notice.value, { politeness: 'assertive' });
  await focusState();
}

/** Projects the set created that exist now, for "Open {project}". */
const createdProjects = computed(() => {
  const s = set.value;
  if (s?.status !== 'applied') return [];
  const ids = new Set(
    s.steps.filter((step) => step.name === 'createProject').map((step) => step.args.project_id),
  );
  return projects.value.filter((p) => ids.has(p.id) && !p.archived_at);
});

/** The playbook the set was rendered from, as its author recorded it. */
const source = computed(() => set.value?.source ?? undefined);
/** That playbook's name in the reader's language; unknown while loading or once it is gone. */
const sourceName = ref<string>();
watch(
  [() => source.value?.playbook_id, i18n.locale],
  async ([id, locale]) => {
    sourceName.value = undefined;
    if (!id) return;
    const answer = await listPlaybooks(fetch, locale);
    if (id !== source.value?.playbook_id || answer.kind !== 'ok') return;
    sourceName.value = answer.value.playbooks.find((p) => p.id === id)?.name;
  },
  { immediate: true },
);

/** The change set this one undoes, for the link to it. */
const reverts = ref<ChangeSet>();
watch(
  () => set.value?.reverts_change_set_id,
  async (id) => {
    reverts.value = undefined;
    if (!id) return;
    const answer = await getChangeSet(id);
    if (answer.kind === 'ok') reverts.value = answer.value;
  },
);

/**
 * Steps of the reverted change set that a revert can't fully undo: they moved items or changed
 * them, and bringing the configuration back leaves the items as they are.
 */
const irreversibleInOriginal = computed(() => {
  const original = reverts.value;
  if (!original || !schema.value) return 0;
  const reversible = new Map(
    schema.value.kinds.flatMap((k) => k.mutations).map((m) => [m.name, m.reversible] as const),
  );
  return original.steps.filter((step) => reversible.get(step.name) === false).length;
});

/** The change set that undoes this one, once it has been applied and someone reverted it. */
const revertedBy = ref<ChangeSet>();
watch(
  () => (set.value?.status === 'applied' ? set.value.id : undefined),
  async (id) => {
    revertedBy.value = undefined;
    if (!id || !set.value) return;
    const found = await findRevertOf(set.value);
    if (set.value?.id === id) revertedBy.value = found;
  },
);

/**
 * Steps can be removed from an open set by its author, the person it was drafted for, and owners
 * and admins. The last step can't go; discarding the set does that.
 */
const canRemoveSteps = computed(
  () =>
    set.value?.status === 'open' &&
    set.value.steps.length > 1 &&
    (mine.value || canApplyChanges(me.value)),
);

/** Removes the step an entry describes, previews again and says how many changes are left. */
async function removeStep(entryId: string, title: string) {
  const s = set.value;
  if (!s || busy.value) return;
  const index = stepOfEntry(entryId);
  if (!(index >= 0 && index < s.steps.length)) return;
  busy.value = 'remove';
  const answer = await updateChangeSet(s.id, { steps: stepsWithout(s, index) });
  busy.value = undefined;
  if (answer.kind === 'applied' || answer.kind === 'proposed') {
    await load();
    announce(t('changes.stepRemoved', { title, count: described.value?.count ?? 0 }));
    await focusState();
    return;
  }
  const reason = answer.kind === 'rejected' ? answer.reasonKey : undefined;
  if (reason === 'change_set.not_open') {
    await load();
    await focusState();
    return;
  }
  toast(
    t('changes.removeFailed', {
      reason:
        (answer.kind === 'rejected' && answer.title) ||
        (reason && i18n.has(`reason.${reason}`)
          ? t(`reason.${reason}`)
          : t('reason.unknown', { key: reason ?? '' })),
    }),
    { kind: 'error' },
  );
}

function requestDiscard() {
  if (busy.value) return;
  if (mine.value) void discard();
  else confirmingDiscard.value = true;
}

async function discard() {
  confirmingDiscard.value = false;
  const s = set.value;
  if (!s) return;
  busy.value = 'discard';
  const answer = await discardChangeSet(s.id);
  busy.value = undefined;
  if (answer.kind === 'applied' || answer.kind === 'proposed') {
    await load();
    toast(t('changes.discarded', { title: s.title }));
    await focusState();
    return;
  }
  if (answer.kind === 'rejected' && answer.reasonKey === 'change_set.not_open') {
    await load();
    await focusState();
    return;
  }
  toast(t('changes.discardFailed'), { kind: 'error' });
}

const byline = computed(() => {
  const s = set.value;
  if (!s) return '';
  const when = ago(s.created_at, formattingLocale(i18n.locale.value));
  return s.on_behalf_of_actor_id && s.on_behalf_of_actor_id !== s.author_actor_id
    ? t('changes.detail.bylineFor', {
        author: name(s.author_actor_id),
        principal: name(s.on_behalf_of_actor_id),
        when,
      })
    : t('changes.detail.byline', { author: name(s.author_actor_id), when });
});
</script>

<template>
  <NotFoundView v-if="notFound" />
  <div v-else class="change-set">
    <nav class="crumbs" :aria-label="t('changes.detail.breadcrumb')">
      <RouterLink :to="{ name: 'changes' }">{{ t('changes.heading') }}</RouterLink>
    </nav>
    <p v-if="failed" class="hint">{{ t('changes.loadFailed') }}</p>
    <p v-else-if="!set" class="hint" aria-busy="true">{{ t('changes.loading') }}</p>
    <template v-else>
      <div class="heading">
        <h1 tabindex="-1" translate="no">{{ set.title }}</h1>
        <span class="status">{{ t(`changes.status.${set.status}`) }}</span>
      </div>
      <p class="byline">{{ byline }}</p>
      <p v-if="source && sourceName" class="source">
        {{ t('changes.source', { playbook: sourceName }) }}
        <RouterLink
          v-if="set.status === 'open'"
          :to="{
            name: 'playbook',
            params: { playbookId: source.playbook_id },
            query: { changeSet: set.id },
          }"
          >{{ t('setup.changeAnswers') }}</RouterLink
        >
      </p>
      <p v-if="set.reverts_change_set_id" class="reverts">
        <RouterLink
          :to="{ name: 'change-set', params: { changeSetId: set.reverts_change_set_id } }"
        >
          {{
            reverts
              ? t('changes.revert.of', { title: reverts.title })
              : t('changes.revert.ofUnknown')
          }}
        </RouterLink>
      </p>
      <p v-if="reverts && irreversibleInOriginal > 0" class="items-note">
        {{ t('changes.revert.itemsNote', { title: reverts.title, count: irreversibleInOriginal }) }}
      </p>
      <p v-if="revertedBy" class="reverts">
        <RouterLink :to="{ name: 'change-set', params: { changeSetId: revertedBy.id } }">
          {{
            t(revertedBy.status === 'applied' ? 'changes.revert.by' : 'changes.revert.drafted', {
              title: revertedBy.title,
            })
          }}
        </RouterLink>
      </p>
      <section
        v-if="set.rationale_md"
        class="why"
        :class="{ agent: author?.kind === 'agent' }"
        aria-labelledby="change-set-why"
      >
        <h2 id="change-set-why">{{ t('changes.detail.why') }}</h2>
        <MarkdownView :source="set.rationale_md" translate="no" />
      </section>
      <p v-if="described?.summary" class="summary">{{ described.summary }}</p>
      <div
        v-if="described && problemCount > 0"
        role="group"
        class="problems"
        aria-labelledby="change-set-problems"
      >
        <h2 id="change-set-problems">
          {{ t('changes.problems.heading', { count: problemCount }) }}
        </h2>
        <ul>
          <li v-for="problem in described.problems" :key="problem.entryId">
            <a
              :href="`#${entryDomId(problem.entryId)}`"
              translate="no"
              @click.prevent="focusEntry(problem.entryId)"
              >{{ problem.title }}</a
            >
            <span class="problem-text">{{ ` ${problem.text}` }}</span>
          </li>
        </ul>
      </div>
      <h2 class="mb-visually-hidden">{{ t('changes.detail.changes') }}</h2>
      <MbDiffList
        v-if="described"
        :sections="described.sections"
        :labels="labels"
        :heading-level="3"
        :proposed="set.status === 'open'"
        :class="{ discarded: set.status === 'discarded' }"
        :aria-busy="previewing || undefined"
      >
        <template #subject="{ entry }">
          <span :id="entryDomId(entry.id)" class="subject" tabindex="-1" translate="no">{{
            entry.title
          }}</span>
        </template>
        <template v-if="canRemoveSteps" #actions="{ entry }">
          <MbMenuButton
            :items="[{ id: 'remove', label: t('changes.removeStep') }]"
            variant="quiet"
            align="end"
            @select="removeStep(entry.id, entry.title)"
          >
            <MbIcon name="more" />
            <span class="mb-visually-hidden">{{
              t('changes.entryMenu', { title: entry.title })
            }}</span>
          </MbMenuButton>
        </template>
      </MbDiffList>
      <div v-if="stateText" ref="decision" class="decision">
        <p :id="`state-${set.id}`" ref="stateElement" class="state" role="status" tabindex="-1">
          {{ stateText }}
        </p>
        <div v-if="set.status === 'applied' && canApply" class="actions">
          <MbButton variant="secondary" :busy="busy === 'revert'" @click="revert">
            {{ t('changes.action.revert') }}
          </MbButton>
          <RouterLink
            v-for="(project, index) in createdProjects"
            :key="project.id"
            :class="['open-project', index === 0 ? 'mb-button--highlight' : 'mb-button--secondary']"
            :to="{ name: 'project', params: { projectKey: project.key } }"
          >
            {{ t('changes.openProject', { project: project.name }) }}
          </RouterLink>
        </div>
        <div v-if="set.status === 'open'" class="actions">
          <MbButton
            v-if="canDiscard"
            variant="secondary"
            aria-keyshortcuts="D"
            :busy="busy === 'discard'"
            @click="requestDiscard"
          >
            {{ t('changes.action.discard') }}
          </MbButton>
          <MbButton
            v-if="canApply"
            variant="highlight"
            class="apply"
            aria-keyshortcuts="A"
            :unavailable="!ready"
            :busy="busy === 'apply' || previewing"
            :aria-describedby="ready ? undefined : `state-${set.id}`"
            @click="requestApply"
          >
            {{ t('changes.action.apply', { count: described?.count ?? set.steps.length }) }}
          </MbButton>
        </div>
      </div>
      <MbDialog
        v-model:open="confirmingApply"
        :title="t('changes.confirm.title', { count: described?.count ?? set.steps.length })"
        :description="t('changes.confirm.body')"
        :close-label="t('changes.close')"
      >
        <ul v-if="risks.length > 0" class="risks">
          <li v-for="risk in risks" :key="risk">{{ risk }}</li>
        </ul>
        <template #actions>
          <MbButton variant="secondary" autofocus @click="confirmingApply = false">{{
            t('changes.confirm.keep')
          }}</MbButton>
          <MbButton variant="highlight" @click="apply">{{ t('changes.confirm.apply') }}</MbButton>
        </template>
      </MbDialog>
      <MbDialog
        v-model:open="confirmingDiscard"
        :title="t('changes.discardConfirm.title', { title: set.title })"
        :description="t('changes.discardConfirm.body', { author: name(set.author_actor_id) })"
        :close-label="t('changes.close')"
      >
        <template #actions>
          <MbButton variant="secondary" autofocus @click="confirmingDiscard = false">{{
            t('changes.discardConfirm.keep')
          }}</MbButton>
          <MbButton variant="danger" @click="discard">{{
            t('changes.discardConfirm.discard')
          }}</MbButton>
        </template>
      </MbDialog>
    </template>
  </div>
</template>

<style scoped>
.change-set {
  max-inline-size: 46rem;
}

.crumbs {
  margin-block-end: var(--mb-space-2);
  font-size: var(--mb-font-size-sm);
}

.heading {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--mb-space-2) var(--mb-space-3);
}

.heading h1 {
  margin: 0;
  overflow-wrap: anywhere;
}

.status {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

.byline,
.hint {
  color: var(--mb-color-text-muted);
}

.why {
  margin-block: var(--mb-space-4);
}

.why h2 {
  margin: 0 0 var(--mb-space-1);
  font-size: var(--mb-font-size-sm);
}

.summary {
  margin-block: var(--mb-space-4);
  font-weight: 550;
}

.why.agent {
  padding: var(--mb-space-3) var(--mb-space-4);
  border-inline-start: 3px solid var(--mb-color-agent-line);
  border-radius: var(--mb-radius-sm);
  background: var(--mb-color-agent-soft);
}

.problems {
  margin-block: var(--mb-space-4);
  padding: var(--mb-space-3) var(--mb-space-4);
  border-inline-start: 3px solid var(--mb-color-danger);
  border-radius: var(--mb-radius-sm);
  background: var(--mb-color-danger-surface);
}

.problems h2 {
  margin: 0 0 var(--mb-space-2);
  font-size: var(--mb-font-size-base);
}

.problems ul {
  display: grid;
  gap: var(--mb-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.problems li {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--mb-space-2);
}

.problems a {
  display: inline-flex;
  align-items: center;
  min-block-size: 1.5rem;
  font-weight: 550;
}

.subject:focus-visible {
  border-radius: 2px;
  outline: 2px solid var(--mb-color-focus);
  outline-offset: 2px;
}

.decision {
  position: sticky;
  inset-block-end: 0;
  margin-block-start: var(--mb-space-6);
  padding-block: var(--mb-space-3) calc(var(--mb-space-3) + env(safe-area-inset-bottom, 0px));
  border-block-start: 1px solid var(--mb-color-hairline);
  background: var(--mb-color-bg);
}

.decision {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-4);
}

.state {
  flex: 1 1 16rem;
  margin: 0;
  color: var(--mb-color-text-muted);
}

.state:focus-visible {
  border-radius: 2px;
  outline: 2px solid var(--mb-color-focus);
  outline-offset: 2px;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
}

@media (width < 40rem) {
  /* The bar of destinations is fixed to the bottom of a phone screen (above the safe area);
     dock above it. */
  .decision {
    inset-block-end: calc(var(--mb-bottom-bar-height, 0px) + env(safe-area-inset-bottom, 0px));
    padding-block-end: var(--mb-space-3);
  }

  .actions {
    flex: 1 1 100%;
  }

  .actions .apply {
    flex: 1 1 60%;
  }
}

.open-project {
  display: inline-flex;
  align-items: center;
  min-block-size: 2.75rem;
  padding-inline: var(--mb-space-4);
  border-radius: var(--mb-radius-md);
  font-weight: 550;
  text-decoration: none;
}

.open-project.mb-button--highlight {
  background: var(--mb-color-highlight);
  color: var(--mb-color-on-highlight);
}

.open-project.mb-button--secondary {
  border: 1px solid var(--mb-color-border);
  color: var(--mb-color-text);
}

.source,
.reverts {
  margin-block: 0 var(--mb-space-2);
}

.items-note {
  max-inline-size: 44rem;
  margin-block: var(--mb-space-2) var(--mb-space-4);
  padding: var(--mb-space-3) var(--mb-space-4);
  border-inline-start: 3px solid var(--mb-color-danger);
  border-radius: var(--mb-radius-sm);
  background: var(--mb-color-danger-surface);
}

.risks {
  margin: 0;
  padding-inline-start: var(--mb-space-5);
}

.discarded {
  opacity: 0.75;
}
</style>
