<script setup lang="ts">
import { useOnline } from '../online.ts';
import { announce, MbButton } from '@meadowboard/ui';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue';
import { useAccount } from '../connection/account.ts';
import { listMembers } from '../connection/members.ts';
import {
  getExport,
  getImport,
  pollDelay,
  startExport,
  startImport,
  type ExportJob,
  type ImportJob,
} from '../connection/transfer.ts';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import SettingsLayout from './SettingsLayout.vue';
import { useRecords, type Project } from '../workspace/index.ts';

const { t, d, list, locale } = useI18n();
const id = useId();
const online = useOnline();
const account = useAccount();
usePageTitle(() => t('transfer.heading'));

const isAdmin = ref(false);
onMounted(async () => {
  if (!account) return;
  const members = await listMembers();
  const me = Array.isArray(members)
    ? members.find((m) => m.actor.id === account.account.actorId)
    : undefined;
  isAdmin.value = me?.role === 'owner' || me?.role === 'admin';
});

// Polling a job until it finishes. Stops when the page goes away.
let alive = true;
onBeforeUnmount(() => {
  alive = false;
});
async function poll<T>(
  read: () => Promise<{ kind: 'ok'; job: T } | { kind: 'problem'; reasonKey: string }>,
  done: (job: T) => boolean,
  update: (job: T) => void,
): Promise<string | undefined> {
  for (let attempt = 0; alive; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, pollDelay(attempt)));
    if (!alive) return undefined;
    const answer = await read();
    if (answer.kind === 'problem') return answer.reasonKey;
    update(answer.job);
    if (done(answer.job)) return undefined;
  }
  return undefined;
}

/** The kinds of entity a job counts, in the order they're listed. */
const KINDS = [
  'projects',
  'teams',
  'items',
  'comments',
  'attachments',
  'item_links',
  'statuses',
  'labels',
  'cycles',
  'releases',
  'proposals',
  'actors',
  'events',
];
const countsText = (counts: Record<string, number> | undefined) => {
  const parts = KINDS.filter((kind) => counts?.[kind]).map((kind) =>
    t(`transfer.count.${kind}`, { count: counts![kind]! }),
  );
  return parts.length === 0 ? t('transfer.count.nothing') : list(parts);
};
const date = (iso: string) => d(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });

const REASONS: Record<string, string> = {
  'import.format_unknown': 'transfer.problem.formatUnknown',
  'import.invalid': 'transfer.problem.invalid',
  'import.reference_missing': 'transfer.problem.referenceMissing',
  'import.id_conflict': 'transfer.problem.idConflict',
  'import.project_key_taken': 'transfer.problem.projectKeyTaken',
  'import.team_key_taken': 'transfer.problem.teamKeyTaken',
  'import.actor_map_invalid': 'transfer.problem.actorMapInvalid',
  'import.too_large': 'transfer.problem.tooLarge',
  'permission.denied': 'transfer.problem.permission',
  'problem.unreachable': 'transfer.problem.unreachable',
};
const reason = (reasonKey: string) => t(REASONS[reasonKey] ?? 'transfer.problem.failed');

// Exporting.
const projects = useRecords<Project>('project');
const sortedProjects = computed(() => {
  const collator = new Intl.Collator(locale.value);
  return projects.value.toSorted((a, b) => collator.compare(a.name, b.name));
});
const scope = ref<'all' | 'some'>('all');
const chosen = ref<string[]>([]);
const includeEvents = ref(false);
const exportJob = ref<ExportJob>();
const exportProblem = ref<string>();
const exporting = computed(() => exportJob.value?.status === 'running');
const exportResult = ref<HTMLElement>();

async function runExport() {
  if (exporting.value || !online.value) return;
  exportProblem.value = undefined;
  if (scope.value === 'some' && chosen.value.length === 0) {
    exportProblem.value = t('transfer.export.chooseProject');
    return;
  }
  const answer = await startExport({
    projects: scope.value === 'some' ? chosen.value : undefined,
    includeEvents: includeEvents.value,
  });
  if (answer.kind === 'problem') {
    exportProblem.value = reason(answer.reasonKey);
    return;
  }
  exportJob.value = answer.job;
  announce(t('transfer.export.started'));
  const failed = await poll(
    () => getExport(answer.job.id),
    (job) => job.status !== 'running',
    (job) => (exportJob.value = job),
  );
  if (failed) exportProblem.value = reason(failed);
  else if (exportJob.value?.status === 'ready') announce(t('transfer.export.ready'));
  else if (exportJob.value?.status === 'failed') exportProblem.value = t('transfer.export.failed');
  await nextTick();
  exportResult.value?.focus();
}

// Importing: check the file first, then import it.
const file = ref<File>();
const remapIds = ref(false);
const importJob = ref<ImportJob>();
const importProblem = ref<string>();
const importing = ref(false);
const importResult = ref<HTMLElement>();
const checked = computed(
  () =>
    importJob.value?.dry_run === true &&
    importJob.value.status === 'done' &&
    importJob.value.problems.length === 0,
);

function pickFile(event: Event) {
  file.value = (event.target as HTMLInputElement).files?.[0];
  importJob.value = undefined;
  importProblem.value = undefined;
}

async function runImport(dryRun: boolean) {
  if (importing.value) return;
  importProblem.value = undefined;
  if (!file.value) {
    importProblem.value = t('transfer.import.chooseFile');
    return;
  }
  importing.value = true;
  const answer = await startImport(file.value, { dryRun, remapIds: remapIds.value });
  if (answer.kind === 'problem') {
    importing.value = false;
    importProblem.value = reason(answer.reasonKey);
    return;
  }
  importJob.value = answer.job;
  const failed = await poll(
    () => getImport(answer.job.id),
    (job) => job.status === 'done' || job.status === 'failed',
    (job) => (importJob.value = job),
  );
  importing.value = false;
  if (failed) importProblem.value = reason(failed);
  const job = importJob.value;
  if (job?.status === 'done')
    announce(t(job.dry_run ? 'transfer.import.checked' : 'transfer.import.done'));
  if (job?.status === 'failed') announce(t('transfer.import.failed'));
  await nextTick();
  importResult.value?.focus();
}
</script>

<template>
  <SettingsLayout :show-nav="Boolean(account)">
    <h1 tabindex="-1">{{ t('transfer.heading') }}</h1>
    <p class="intro">{{ t('transfer.intro') }}</p>

    <p v-if="!account" class="hint">{{ t('transfer.noServer') }}</p>
    <template v-else>
      <section :aria-labelledby="`${id}-export`">
        <h2 :id="`${id}-export`">{{ t('transfer.export') }}</h2>
        <p class="hint">{{ t('transfer.export.hint') }}</p>
        <form class="form" novalidate @submit.prevent="runExport">
          <fieldset>
            <legend>{{ t('transfer.export.what') }}</legend>
            <label class="choice">
              <input v-model="scope" type="radio" :name="`${id}-scope`" value="all" />
              <span>{{ t('transfer.export.all') }}</span>
            </label>
            <label class="choice">
              <input v-model="scope" type="radio" :name="`${id}-scope`" value="some" />
              <span>{{ t('transfer.export.some') }}</span>
            </label>
            <div
              v-if="scope === 'some'"
              class="nested"
              role="group"
              :aria-label="t('transfer.export.projects')"
            >
              <label v-for="project in sortedProjects" :key="project.id" class="choice">
                <input v-model="chosen" type="checkbox" :value="project.id" />
                <span translate="no">{{ project.name }}</span>
              </label>
            </div>
          </fieldset>
          <label class="choice">
            <input
              v-model="includeEvents"
              type="checkbox"
              :aria-describedby="`${id}-events-hint`"
            />
            <span>
              {{ t('transfer.export.events') }}
              <span :id="`${id}-events-hint`" class="hint">{{
                t('transfer.export.eventsHint')
              }}</span>
            </span>
          </label>
          <div>
            <MbButton
              type="submit"
              :busy="exporting"
              :unavailable="!online"
              :aria-describedby="online ? undefined : `${id}-export-offline`"
              >{{ t('transfer.export.start') }}</MbButton
            >
            <p v-if="!online" :id="`${id}-export-offline`" class="hint">
              {{ t('app.onlineOnlyAction') }}
            </p>
          </div>
        </form>
        <p v-if="exportProblem" class="problem" role="alert">{{ exportProblem }}</p>
        <div
          v-if="exportJob && exportJob.status !== 'running'"
          ref="exportResult"
          class="result"
          tabindex="-1"
        >
          <template v-if="exportJob.status === 'ready' && exportJob.download_url">
            <p>{{ t('transfer.export.contains', { contents: countsText(exportJob.counts) }) }}</p>
            <p>
              <a :href="exportJob.download_url" download>{{ t('transfer.export.download') }}</a>
            </p>
            <p v-if="exportJob.expires_at" class="hint">
              {{ t('transfer.export.expires', { date: date(exportJob.expires_at) }) }}
            </p>
          </template>
        </div>
        <p v-else-if="exporting" class="hint">{{ t('transfer.export.running') }}</p>
      </section>

      <section v-if="isAdmin" :aria-labelledby="`${id}-import`">
        <h2 :id="`${id}-import`">{{ t('transfer.import') }}</h2>
        <p class="hint">{{ t('transfer.import.hint') }}</p>
        <form class="form" novalidate @submit.prevent="runImport(!checked)">
          <div class="field">
            <label :for="`${id}-file`">{{ t('transfer.import.file') }}</label>
            <input
              :id="`${id}-file`"
              type="file"
              accept="application/json,.json"
              @change="pickFile"
            />
          </div>
          <label class="choice">
            <input
              v-model="remapIds"
              type="checkbox"
              :aria-describedby="`${id}-remap-hint`"
              @change="importJob = undefined"
            />
            <span>
              {{ t('transfer.import.remap') }}
              <span :id="`${id}-remap-hint`" class="hint">{{
                t('transfer.import.remapHint')
              }}</span>
            </span>
          </label>
          <div class="buttons">
            <MbButton
              v-if="!checked"
              type="submit"
              variant="secondary"
              :busy="importing"
              :unavailable="!online"
              :aria-describedby="online ? undefined : `${id}-import-offline`"
              >{{ t('transfer.import.check') }}</MbButton
            >
            <MbButton
              v-else
              type="submit"
              :busy="importing"
              :unavailable="!online"
              :aria-describedby="online ? undefined : `${id}-import-offline`"
              >{{ t('transfer.import.start') }}</MbButton
            >
            <p v-if="!online" :id="`${id}-import-offline`" class="hint">
              {{ t('app.onlineOnlyAction') }}
            </p>
          </div>
        </form>
        <p v-if="importProblem" class="problem" role="alert">{{ importProblem }}</p>
        <div v-if="importJob && !importing" ref="importResult" class="result" tabindex="-1">
          <template v-if="importJob.status === 'done'">
            <p v-if="importJob.dry_run">
              {{ t('transfer.import.wouldAdd', { contents: countsText(importJob.counts) }) }}
            </p>
            <p v-else>
              {{ t('transfer.import.added', { contents: countsText(importJob.counts) }) }}
            </p>
          </template>
          <template v-else-if="importJob.status === 'failed'">
            <p>{{ t('transfer.import.problems', { count: importJob.problems.length }) }}</p>
            <ul class="problems">
              <li v-for="(problem, index) in importJob.problems.slice(0, 50)" :key="index">
                {{ reason(problem.reason_key) }}
                <code translate="no">{{ problem.pointer || '/' }}</code>
              </li>
            </ul>
            <p v-if="importJob.problems.length > 50" class="hint">
              {{ t('transfer.import.moreProblems', { count: importJob.problems.length - 50 }) }}
            </p>
          </template>
        </div>
      </section>
    </template>
  </SettingsLayout>
</template>

<style scoped>
.intro {
  max-inline-size: 44rem;
  margin-block: 0 var(--mb-space-6);
  color: var(--mb-color-text-muted);
}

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
  display: block;
  margin-block: var(--mb-space-1) 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.form {
  display: grid;
  gap: var(--mb-space-4);
  margin-block-start: var(--mb-space-4);
}

fieldset {
  margin: 0;
  padding: 0;
  border: 0;
}

legend {
  padding: 0;
  font-weight: 600;
}

.field {
  display: grid;
  gap: var(--mb-space-1);
}

.field label {
  font-weight: 600;
}

.field input {
  min-block-size: var(--mb-control-md);
}

.choice {
  display: flex;
  align-items: flex-start;
  gap: var(--mb-space-2);
  min-block-size: 1.5rem;
  margin-block-start: var(--mb-space-2);
}

.choice input {
  flex: none;
  inline-size: 1.125rem;
  block-size: 1.125rem;
  margin: 0.15rem 0 0;
  accent-color: var(--mb-color-accent);
}

.nested {
  padding-inline-start: var(--mb-space-6);
}

.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
}

.buttons .hint {
  flex-basis: 100%;
  margin: 0;
}

.result {
  margin-block-start: var(--mb-space-4);
  padding: var(--mb-space-3) var(--mb-space-4);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-md);
}

.result p {
  margin-block: 0 var(--mb-space-2);
}

.problems {
  margin: 0;
  padding-inline-start: var(--mb-space-5);
}

.problems code {
  margin-inline-start: var(--mb-space-2);
  font-size: var(--mb-font-size-sm);
  overflow-wrap: anywhere;
}

.problem {
  max-inline-size: 44rem;
  margin-block: var(--mb-space-4) 0;
  padding-inline-start: var(--mb-space-3);
  border-inline-start: 3px solid var(--mb-color-danger);
}
</style>
