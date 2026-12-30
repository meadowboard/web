<script setup lang="ts">
import { useOnline } from '../online.ts';
import { announce, MbButton } from '@meadowboard/ui';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue';
import { uuidv7 } from '@meadowboard/sync-core';
import { useAccount } from '../connection/account.ts';
import { listMembers, type Member } from '../connection/members.ts';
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
import { readTable } from '../transfer/csv.ts';
import {
  buildDocument,
  PROJECT_KEY,
  projectsOf,
  type SourceItem,
  type SourceProject,
  type StatusCategory,
} from '../transfer/document.ts';
import { isJira, readJira } from '../transfer/jira.ts';
import { isLinear, readLinear } from '../transfer/linear.ts';
import { isTrello, readTrello } from '../transfer/trello.ts';
import { isAsana, readAsana } from '../transfer/asana.ts';
import { isSpreadsheet, readSpreadsheet } from '../transfer/spreadsheet.ts';
import PageHeading from './PageHeading.vue';

const { t, d, list, locale } = useI18n();
const id = useId();
const online = useOnline();
const account = useAccount();
usePageTitle(() => t('transfer.heading'));

const isAdmin = ref(false);
const members = ref<Member[]>([]);
onMounted(async () => {
  if (!account) return;
  const answer = await listMembers();
  if (Array.isArray(answer)) members.value = answer;
  const me = members.value.find((m) => m.actor.id === account.account.actorId);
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

// Another tracker's CSV export is turned into a Meadowboard export here, in the browser, and
// then checked and imported like any other export.
const converted = ref<Read & { projects: SourceProject[] }>();
const keys = ref<Record<string, string>>({});
const takenKeys = computed(() => new Set(projects.value.map((p) => p.key)));
function keyProblem(sourceKey: string): string | undefined {
  const key = keys.value[sourceKey] ?? '';
  if (!PROJECT_KEY.test(key)) return t('transfer.import.keyInvalid');
  if (takenKeys.value.has(key)) return t('transfer.import.keyTaken');
  const twice = Object.entries(keys.value).some(([k, v]) => k !== sourceKey && v === key);
  return twice ? t('transfer.import.keyTwice') : undefined;
}

function setKey(sourceKey: string, event: Event) {
  keys.value = {
    ...keys.value,
    [sourceKey]: (event.target as HTMLInputElement).value.trim().toUpperCase(),
  };
  importJob.value = undefined;
}

/**
 * Trello boards and Asana projects are JSON too; anything this large is a Meadowboard export,
 * sent as it is.
 */
const TRELLO_MAX_BYTES = 100 * 1024 * 1024;

type Read = {
  source: 'linear' | 'jira' | 'trello' | 'asana' | 'spreadsheet';
  items: SourceItem[];
  skipped: number;
  statuses?: Record<string, { name: string; category: StatusCategory }[]>;
};

/** Reads another tracker's export, `undefined` for a Meadowboard export, or a problem's key. */
async function readSource(picked: File): Promise<Read | string | undefined> {
  const now = new Date().toISOString();
  const name = picked.name.toLowerCase();
  if (name.endsWith('.csv') || picked.type === 'text/csv') {
    const table = readTable(await picked.text());
    if (isLinear(table))
      return {
        source: 'linear',
        ...readLinear(table, {
          now,
          cycleName: (number) => t('transfer.import.cycleName', { number }),
        }),
      };
    if (isJira(table)) return { source: 'jira', ...readJira(table, { now }) };
    if (isSpreadsheet(table))
      return {
        source: 'spreadsheet',
        ...readSpreadsheet(table, { now, projectName: picked.name.replace(/\.csv$/i, '') }),
      };
    return 'transfer.import.csvUnknown';
  }
  if (picked.size > TRELLO_MAX_BYTES) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(await picked.text());
  } catch {
    return undefined;
  }
  const baseName = picked.name.replace(/\.json$/i, '');
  if (isTrello(parsed))
    return { source: 'trello', ...readTrello(parsed, { now, boardName: baseName }) };
  if (isAsana(parsed))
    return { source: 'asana', ...readAsana(parsed, { now, projectName: baseName }) };
  return undefined;
}

async function pickFile(event: Event) {
  file.value = (event.target as HTMLInputElement).files?.[0];
  importJob.value = undefined;
  importProblem.value = undefined;
  converted.value = undefined;
  keys.value = {};
  const picked = file.value;
  if (!picked) return;
  const read = await readSource(picked);
  if (file.value !== picked || read === undefined) return;
  if (typeof read === 'string') {
    importProblem.value = t(read);
    return;
  }
  if (read.items.length === 0) {
    importProblem.value = t('transfer.import.empty');
    return;
  }
  const found = projectsOf(read.items);
  converted.value = { ...read, projects: found };
  keys.value = Object.fromEntries(found.map((p) => [p.key, p.key]));
}

/** What to upload: the file itself, or the export document made from the CSV. */
function documentToSend(): Blob | undefined {
  const source = converted.value;
  if (!source) return file.value;
  const me = members.value.find((m) => m.actor.id === account?.account.actorId);
  const importer = me
    ? { ...me.actor, email: me.email }
    : { id: account!.account.actorId, kind: 'human', display_name: '' };
  const document = buildDocument(source.items, {
    members: members.value.map((m) => ({ ...m.actor, email: m.email })),
    importer,
    keys: keys.value,
    statuses: source.statuses,
    now: new Date().toISOString(),
    newId: uuidv7,
  });
  return new Blob([JSON.stringify(document)], { type: 'application/json' });
}

async function runImport(dryRun: boolean) {
  if (importing.value) return;
  importProblem.value = undefined;
  if (!file.value) {
    importProblem.value = t('transfer.import.chooseFile');
    return;
  }
  if (converted.value && converted.value.projects.some((p) => keyProblem(p.key))) {
    importProblem.value = t('transfer.import.fixKeys');
    return;
  }
  const document = documentToSend();
  if (!document) return;
  importing.value = true;
  const answer = await startImport(document, {
    dryRun,
    remapIds: converted.value ? false : remapIds.value,
  });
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
    <PageHeading :heading="t('transfer.heading')" />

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
              accept="application/json,.json,text/csv,.csv"
              :aria-describedby="`${id}-file-hint`"
              @change="pickFile"
            />
            <p :id="`${id}-file-hint`" class="hint">{{ t('transfer.import.fileHint') }}</p>
          </div>
          <fieldset v-if="converted" class="keys">
            <legend>{{ t(`transfer.import.from.${converted.source}`) }}</legend>
            <p class="hint">
              {{
                t(`transfer.import.found.${converted.source}`, {
                  items: converted.items.length,
                  projects: converted.projects.length,
                })
              }}
              <template v-if="converted.skipped">
                {{ t('transfer.import.skipped', { count: converted.skipped }) }}
              </template>
            </p>
            <div v-for="project in converted.projects" :key="project.key" class="field">
              <label :for="`${id}-key-${project.key}`">{{
                t('transfer.import.projectKey', { name: project.name })
              }}</label>
              <input
                :id="`${id}-key-${project.key}`"
                :value="keys[project.key]"
                class="key"
                type="text"
                autocapitalize="characters"
                spellcheck="false"
                maxlength="10"
                :aria-invalid="keyProblem(project.key) ? 'true' : undefined"
                :aria-describedby="
                  keyProblem(project.key) ? `${id}-key-${project.key}-problem` : undefined
                "
                @input="setKey(project.key, $event)"
              />
              <p
                v-if="keyProblem(project.key)"
                :id="`${id}-key-${project.key}-problem`"
                class="field-problem"
              >
                {{ keyProblem(project.key) }}
              </p>
            </div>
          </fieldset>
          <label v-if="!converted" class="choice">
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

.keys {
  display: grid;
  gap: var(--mb-space-3);
  margin-block-start: var(--mb-space-2);
}

.key {
  max-inline-size: 12ch;
  font-family: var(--mb-font-mono, monospace);
}

.field-problem {
  margin: 0;
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
}

.problem {
  max-inline-size: 44rem;
  margin-block: var(--mb-space-4) 0;
  color: var(--mb-color-danger);
}
</style>
