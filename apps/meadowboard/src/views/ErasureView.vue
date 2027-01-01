<script setup lang="ts">
import { announce, MbButton, MbDialog } from '@meadowboard/ui';
import { computed, nextTick, onMounted, ref, useId } from 'vue';
import { useAccount } from '../connection/account.ts';
import {
  eraseContent,
  erasePerson,
  listAllActors,
  listDeletedContent,
  listErasureHolds,
  setErasureHold,
  type DeletedContent,
  type ErasureHold,
  type ListedActor,
} from '../connection/erasure.ts';
import { listMembers } from '../connection/members.ts';
import { useI18n } from '../i18n/index.ts';
import { useOnline } from '../online.ts';
import { usePageTitle } from '../page-title.ts';
import { useRecords, type Project } from '../workspace/index.ts';
import SettingsLayout from './SettingsLayout.vue';
import PageHeading from './PageHeading.vue';

/**
 * Where owners and admins erase the text of deleted content and the personal data of
 * people who left, and where owners keep a project's content from being erased.
 */
const { t, d, locale } = useI18n();
const id = useId();
const online = useOnline();
const account = useAccount();
usePageTitle(() => t('erasure.heading'));

/** `loading` until the server said whether this person may erase. */
const access = ref<'loading' | 'failed' | 'denied' | 'allowed'>('loading');
const isOwner = ref(false);
const actors = ref<ListedActor[]>([]);
const memberIds = ref(new Set<string>());
const holds = ref<ErasureHold[]>([]);
const problem = ref<string>();

const collator = computed(() => new Intl.Collator(locale.value));
const actorById = computed(() => new Map(actors.value.map((actor) => [actor.id, actor])));
function nameOf(actorId: string | null): string {
  const actor = actorId ? actorById.value.get(actorId) : undefined;
  if (actor?.erased) return t('actor.erased');
  return actor?.display_name ?? t('activity.someone');
}

const projects = useRecords<Project>('project');
const sortedProjects = computed(() =>
  projects.value.toSorted((a, b) => collator.value.compare(a.name, b.name)),
);
const projectName = (projectId: string) =>
  projects.value.find((project) => project.id === projectId)?.name ?? t('erasure.unknownProject');

const date = (iso: string) => d(new Date(iso), { dateStyle: 'medium' });

/** Messages for the reasons the server can give; anything else is a generic failure. */
const REASONS: Record<string, string> = {
  'erasure.held': 'erasure.error.held',
  'member.still_member': 'erasure.error.stillMember',
  'permission.denied': 'erasure.error.permission',
  'problem.unreachable': 'erasure.error.unreachable',
};
const fail = (reasonKey: string) => {
  problem.value = t(REASONS[reasonKey] ?? 'erasure.error.failed');
};

async function load() {
  const [members, everyone, held] = await Promise.all([
    listMembers(),
    listAllActors(),
    listErasureHolds(),
    loadContent(),
  ]);
  if (members === 'forbidden' || (held.kind === 'problem' && held.status === 403)) {
    access.value = 'denied';
    return;
  }
  if (!members || !Array.isArray(everyone) || held.kind === 'problem') {
    access.value = 'failed';
    return;
  }
  memberIds.value = new Set(members.map((member) => member.actor.id));
  isOwner.value =
    members.find((member) => member.actor.id === account?.account.actorId)?.role === 'owner';
  actors.value = everyone;
  holds.value = held.value.holds;
  access.value = 'allowed';
}
onMounted(() => {
  if (account) void load();
});

// Deleted content.
const project = ref('');
const author = ref('');
const show = ref<'open' | 'erased' | 'all'>('open');
const entries = ref<DeletedContent[]>();
const cursor = ref<string | null>(null);
const contentFailed = ref(false);
const loadingMore = ref(false);
const contentHeading = ref<HTMLElement>();
const authors = computed(() =>
  actors.value
    .filter((actor) => !actor.erased)
    .toSorted((a, b) => collator.value.compare(a.display_name, b.display_name)),
);
/** Counts the lists asked for, so an answer to earlier filters is dropped. */
let asked = 0;

async function loadContent(more = false) {
  const turn = ++asked;
  if (more) loadingMore.value = true;
  const answer = await listDeletedContent(
    {
      projectId: project.value || undefined,
      authorId: author.value || undefined,
      erased: show.value === 'all' ? undefined : show.value === 'erased',
    },
    more ? cursor.value : null,
  );
  if (turn !== asked) return;
  loadingMore.value = false;
  contentFailed.value = answer.kind === 'problem';
  if (answer.kind === 'problem') return;
  entries.value = [...(more ? (entries.value ?? []) : []), ...answer.value.deleted_content];
  cursor.value = answer.value.next_cursor;
}

function titleOf(entry: DeletedContent): string {
  if (entry.kind === 'comment') return t('erasure.content.comment', { reference: entry.reference });
  if (entry.kind === 'project_update')
    return t('erasure.content.update', { project: projectName(entry.project_id) });
  if (entry.kind === 'document')
    return entry.title
      ? t('erasure.content.document', {
          title: entry.title,
          project: projectName(entry.project_id),
        })
      : t('erasure.content.documentErased', { project: projectName(entry.project_id) });
  return entry.title
    ? t('activity.itemName', { reference: entry.reference, title: entry.title })
    : entry.reference;
}

// People who left, and people an import brought.
const peopleHeading = ref<HTMLElement>();
const people = computed(() =>
  actors.value
    .filter((actor) => actor.kind === 'human' && !actor.erased && !memberIds.value.has(actor.id))
    .toSorted((a, b) => collator.value.compare(a.display_name, b.display_name)),
);

// Erasing, after a confirmation.
type Target = { content: DeletedContent } | { person: ListedActor };
const target = ref<Target>();
const erasing = ref(false);
const confirming = computed({
  get: () => target.value !== undefined,
  set: (open) => {
    if (!open) target.value = undefined;
  },
});
const targetName = computed(() => {
  if (!target.value) return '';
  return 'content' in target.value
    ? titleOf(target.value.content)
    : target.value.person.display_name;
});
const targetBody = computed(() => {
  if (!target.value || 'person' in target.value) return t('erasure.confirm.person');
  return t(`erasure.confirm.${target.value.content.kind}`);
});

function ask(next: Target) {
  problem.value = undefined;
  target.value = next;
}

async function erase() {
  const chosen = target.value;
  if (!chosen || erasing.value || !online.value) return;
  erasing.value = true;
  const name = targetName.value;
  const result =
    'content' in chosen ? await eraseContent(chosen.content) : await erasePerson(chosen.person.id);
  erasing.value = false;
  target.value = undefined;
  if (result.kind === 'rejected') {
    fail(result.reasonKey);
    return;
  }
  if ('content' in chosen) {
    await loadContent();
    announce(t('erasure.content.done', { name }));
  } else {
    actors.value = actors.value.map((actor) =>
      actor.id === chosen.person.id ? { ...actor, erased: true } : actor,
    );
    if (author.value === chosen.person.id) {
      author.value = '';
      await loadContent();
    }
    announce(t('erasure.people.done', { name }));
  }
  // The button is gone with its row, so focus moves to the list's heading.
  await nextTick();
  ('content' in chosen ? contentHeading : peopleHeading).value?.focus();
}

// Holds.
const holdsHeading = ref<HTMLElement>();
const toHold = ref('');
const changingHold = ref<string>();
const heldIds = computed(() => new Set(holds.value.map((hold) => hold.project_id)));
const holdable = computed(() => sortedProjects.value.filter((p) => !heldIds.value.has(p.id)));

async function changeHold(projectId: string, held: boolean) {
  if (!projectId || changingHold.value || !online.value) return;
  problem.value = undefined;
  changingHold.value = projectId;
  const result = await setErasureHold(projectId, held);
  if (result.kind === 'applied') {
    const [now] = await Promise.all([listErasureHolds(), loadContent()]);
    if (now.kind === 'ok') holds.value = now.value.holds;
  }
  changingHold.value = undefined;
  if (result.kind === 'rejected') {
    fail(result.reasonKey);
    return;
  }
  toHold.value = '';
  announce(
    t(held ? 'erasure.holds.set' : 'erasure.holds.released', { project: projectName(projectId) }),
  );
  if (!held) {
    await nextTick();
    holdsHeading.value?.focus();
  }
}
</script>

<template>
  <SettingsLayout :show-nav="Boolean(account)">
    <PageHeading :heading="t('erasure.heading')" :help="t('erasure.intro')" />

    <p v-if="!account" class="hint">{{ t('erasure.noServer') }}</p>
    <p v-else-if="access === 'denied'" class="hint">{{ t('erasure.denied') }}</p>
    <p v-else-if="access === 'failed'" class="problem" role="alert">
      {{ t('erasure.loadFailed') }}
    </p>
    <template v-else-if="access === 'allowed'">
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <p v-if="!online" :id="`${id}-offline`" class="hint offline">
        {{ t('app.onlineOnlyAction') }}
      </p>

      <section :aria-labelledby="`${id}-content`">
        <h2 :id="`${id}-content`" ref="contentHeading" tabindex="-1">
          {{ t('erasure.content.heading') }}
        </h2>
        <p class="hint">{{ t('erasure.content.hint') }}</p>
        <div class="filters">
          <div class="field">
            <label :for="`${id}-project`">{{ t('erasure.filter.project') }}</label>
            <select :id="`${id}-project`" v-model="project" @change="loadContent()">
              <option value="">{{ t('erasure.filter.anyProject') }}</option>
              <option v-for="p in sortedProjects" :key="p.id" :value="p.id" translate="no">
                {{ p.name }}
              </option>
            </select>
          </div>
          <div class="field">
            <label :for="`${id}-author`">{{ t('erasure.filter.author') }}</label>
            <select :id="`${id}-author`" v-model="author" @change="loadContent()">
              <option value="">{{ t('erasure.filter.anyone') }}</option>
              <option v-for="a in authors" :key="a.id" :value="a.id" translate="no">
                {{ a.display_name }}
              </option>
            </select>
          </div>
          <div class="field">
            <label :for="`${id}-show`">{{ t('erasure.filter.show') }}</label>
            <select :id="`${id}-show`" v-model="show" @change="loadContent()">
              <option value="open">{{ t('erasure.filter.open') }}</option>
              <option value="erased">{{ t('erasure.filter.erased') }}</option>
              <option value="all">{{ t('erasure.filter.all') }}</option>
            </select>
          </div>
        </div>
        <p v-if="contentFailed" class="problem" role="alert">{{ t('erasure.loadFailed') }}</p>
        <p v-else-if="entries?.length === 0" class="hint" role="status">
          {{ t('erasure.content.none') }}
        </p>
        <ul v-else-if="entries" class="rows" :aria-labelledby="`${id}-content`">
          <li v-for="entry in entries" :key="entry.id" class="row">
            <div class="row-text">
              <p class="row-title">{{ titleOf(entry) }}</p>
              <p class="hint">
                {{
                  t('erasure.content.detail', {
                    author: nameOf(entry.author_id),
                    date: date(entry.deleted_at),
                    name: nameOf(entry.deleted_by),
                  })
                }}
              </p>
              <p v-if="entry.erased_at" class="hint">
                {{
                  t('erasure.content.erased', {
                    date: date(entry.erased_at),
                    name: nameOf(entry.erased_by),
                  })
                }}
              </p>
            </div>
            <span v-if="!entry.erased_at && entry.held" class="badge">{{
              t('erasure.content.held')
            }}</span>
            <MbButton
              v-else-if="!entry.erased_at"
              variant="secondary"
              size="sm"
              :unavailable="!online"
              :aria-describedby="online ? undefined : `${id}-offline`"
              :aria-label="t('erasure.eraseLabel', { name: titleOf(entry) })"
              @click="online && ask({ content: entry })"
              >{{ t('erasure.erase') }}</MbButton
            >
          </li>
        </ul>
        <MbButton
          v-if="cursor && !contentFailed"
          variant="secondary"
          class="more"
          :busy="loadingMore"
          @click="loadContent(true)"
          >{{ t('erasure.content.more') }}</MbButton
        >
      </section>

      <section :aria-labelledby="`${id}-people`">
        <h2 :id="`${id}-people`" ref="peopleHeading" tabindex="-1">
          {{ t('erasure.people.heading') }}
        </h2>
        <p class="hint">{{ t('erasure.people.hint') }}</p>
        <p v-if="people.length === 0" class="hint">{{ t('erasure.people.none') }}</p>
        <ul v-else class="rows" :aria-labelledby="`${id}-people`">
          <li v-for="person in people" :key="person.id" class="row">
            <p class="row-title row-text" translate="no">{{ person.display_name }}</p>
            <MbButton
              variant="secondary"
              size="sm"
              :unavailable="!online"
              :aria-describedby="online ? undefined : `${id}-offline`"
              :aria-label="t('erasure.eraseLabel', { name: person.display_name })"
              @click="online && ask({ person })"
              >{{ t('erasure.erase') }}</MbButton
            >
          </li>
        </ul>
      </section>

      <section :aria-labelledby="`${id}-holds`">
        <h2 :id="`${id}-holds`" ref="holdsHeading" tabindex="-1">
          {{ t('erasure.holds.heading') }}
        </h2>
        <p class="hint">{{ t(isOwner ? 'erasure.holds.hint' : 'erasure.holds.hintAdmin') }}</p>
        <form
          v-if="isOwner && holdable.length > 0"
          class="filters"
          @submit.prevent="changeHold(toHold, true)"
        >
          <div class="field">
            <label :for="`${id}-hold`">{{ t('erasure.holds.project') }}</label>
            <select :id="`${id}-hold`" v-model="toHold" required>
              <option value="" disabled>{{ t('erasure.holds.choose') }}</option>
              <option v-for="p in holdable" :key="p.id" :value="p.id" translate="no">
                {{ p.name }}
              </option>
            </select>
          </div>
          <MbButton
            type="submit"
            variant="secondary"
            :busy="changingHold !== undefined && changingHold === toHold"
            :unavailable="!online"
            :aria-describedby="online ? undefined : `${id}-offline`"
            >{{ t('erasure.holds.add') }}</MbButton
          >
        </form>
        <p v-if="holds.length === 0" class="hint">{{ t('erasure.holds.none') }}</p>
        <ul v-else class="rows" :aria-labelledby="`${id}-holds`">
          <li v-for="hold in holds" :key="hold.project_id" class="row">
            <div class="row-text">
              <p class="row-title" translate="no">{{ projectName(hold.project_id) }}</p>
              <p class="hint">
                {{
                  t('erasure.holds.detail', {
                    date: date(hold.held_at),
                    name: nameOf(hold.held_by),
                  })
                }}
              </p>
            </div>
            <MbButton
              v-if="isOwner"
              variant="secondary"
              size="sm"
              :busy="changingHold === hold.project_id"
              :unavailable="!online"
              :aria-describedby="online ? undefined : `${id}-offline`"
              :aria-label="
                t('erasure.holds.releaseLabel', { project: projectName(hold.project_id) })
              "
              @click="changeHold(hold.project_id, false)"
              >{{ t('erasure.holds.release') }}</MbButton
            >
          </li>
        </ul>
      </section>

      <MbDialog
        v-model:open="confirming"
        :title="t('erasure.confirm.title', { name: targetName })"
        :description="targetBody"
        :close-label="t('erasure.confirm.close')"
      >
        <template #actions>
          <MbButton variant="secondary" autofocus @click="target = undefined">{{
            t('erasure.confirm.cancel')
          }}</MbButton>
          <MbButton variant="danger" :busy="erasing" @click="erase">{{
            t('erasure.confirm.erase')
          }}</MbButton>
        </template>
      </MbDialog>
    </template>
  </SettingsLayout>
</template>

<style scoped>
section {
  max-inline-size: 48rem;
}

section + section {
  margin-block-start: var(--mb-space-8);
}

h2 {
  margin-block: 0 var(--mb-space-2);
  padding-block-end: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-hairline);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 650;
}

.hint {
  max-inline-size: 44rem;
  margin-block: var(--mb-space-1) 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  overflow-wrap: anywhere;
}

.offline {
  margin-block-end: var(--mb-space-4);
}

.filters {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--mb-space-3);
  margin-block: var(--mb-space-3);
}

.field {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
  min-inline-size: 0;
}

.field label {
  font-weight: 600;
}

select {
  max-inline-size: 16rem;
  min-block-size: var(--mb-control-md);
}

.rows {
  margin: 0;
  padding: 0;
  list-style: none;
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-4);
  padding-block: var(--mb-space-3);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.row-text {
  flex: 1 1 16rem;
  min-inline-size: 0;
}

.row p {
  margin-block: 0;
}

.row-title {
  font-weight: 600;
  overflow-wrap: anywhere;
}

.badge {
  font-size: var(--mb-font-size-xs);
  font-weight: 500;
  color: var(--mb-color-text-muted);
}

.more {
  margin-block-start: var(--mb-space-3);
}

.problem {
  max-inline-size: 44rem;
  margin-block: 0 var(--mb-space-4);
  color: var(--mb-color-danger);
}

@media (forced-colors: active) {
  .badge {
    border-color: CanvasText;
  }
}
</style>
