<script setup lang="ts">
import { MbButton, MbDiffList, type DiffListLabels } from '@meadowboard/ui';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import { createChangeSet, getChangeSet, updateChangeSet } from '../connection/change-sets.ts';
import {
  getConfig,
  getConfigSchema,
  type ConfigSchema,
  type WorkspaceConfig,
} from '../connection/config.ts';
import { canApplyChanges, useMe } from '../connection/me.ts';
import { listPlaybooks, renderPlaybook, type PlaybookSummary } from '../connection/playbooks.ts';
import { describeChangeSet, type DescribedChanges } from '../changes/describe.ts';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import NotFoundView from '../views/NotFoundView.vue';
import SettingsLayout from '../views/SettingsLayout.vue';
import { useRecords, type Actor } from '../workspace/index.ts';
import {
  answersFromSource,
  checkAnswers,
  initialAnswers,
  pointedQuestion,
  toRequest,
  type AnswerError,
  type FormAnswers,
} from './answers.ts';
import PlaybookQuestion from './PlaybookQuestion.vue';

/** How long after the last change the outline is drawn again. */
const OUTLINE_DELAY_MS = 400;

const props = defineProps<{ playbookId: string }>();

const i18n = useI18n();
const { t, locale } = i18n;
const route = useRoute();
const router = useRouter();
const account = useAccount();
const me = useMe();
const actors = useRecords<Actor>('actor');

const playbook = ref<PlaybookSummary>();
const notFound = ref(false);
const failed = ref(false);
const answers = ref<FormAnswers>({});
/** The change set "Change answers" came back from, which a submit updates. */
const changeSetId = computed(() =>
  typeof route.query.changeSet === 'string' ? route.query.changeSet : undefined,
);

usePageTitle(() => playbook.value?.name ?? t('setup.heading'));

async function load() {
  const answer = await listPlaybooks(fetch, locale.value);
  if (answer.kind !== 'ok') {
    failed.value = true;
    return;
  }
  const found = answer.value.playbooks.find((p) => p.id === props.playbookId);
  notFound.value = !found;
  if (!found) return;
  if (!playbook.value) {
    const source = changeSetId.value ? await recordedSource(changeSetId.value) : undefined;
    answers.value =
      source?.playbook_id === found.id
        ? answersFromSource(found.questions, source.answers)
        : initialAnswers(found.questions);
  }
  playbook.value = found;
}

/** The playbook and answers a change set recorded, to start "Change answers" from. */
async function recordedSource(id: string) {
  const answer = await getChangeSet(id);
  return answer.kind === 'ok' ? (answer.value.source ?? undefined) : undefined;
}
watch([() => props.playbookId, locale], load, { immediate: true });

/**
 * Errors show from the first submit on, then follow the answers. Showing them when a field is
 * left would move the submit button while it is being pressed.
 */
const submitted = ref(false);
const serverErrors = ref<Record<string, string>>({});
const clientErrors = computed<Record<string, AnswerError>>(() =>
  playbook.value ? checkAnswers(playbook.value.questions, answers.value) : {},
);
function errorFor(id: string): string | undefined {
  if (serverErrors.value[id]) return serverErrors.value[id];
  const error = clientErrors.value[id];
  if (!error || !submitted.value) return undefined;
  return t(error.key, error.values);
}
const shownErrors = computed(() =>
  (playbook.value?.questions ?? []).flatMap((q) => {
    const text = errorFor(q.id);
    return text ? [{ id: q.id, label: q.label, text }] : [];
  }),
);
function setAnswer(id: string, value: FormAnswers[string]) {
  answers.value = { ...answers.value, [id]: value };
  delete serverErrors.value[id];
}

const questionRefs = new Map<string, InstanceType<typeof PlaybookQuestion>>();
function focusQuestion(id: string) {
  questionRefs.get(id)?.focus();
}

// The outline: what the answers would create, drawn from the rendered steps.
const config = ref<WorkspaceConfig>();
const schema = ref<ConfigSchema>();
void Promise.all([getConfig(), getConfigSchema()]).then(([c, s]) => {
  if (c.kind === 'ok') config.value = c.value;
  if (s.kind === 'ok') schema.value = s.value;
});
const outline = ref<DescribedChanges>();
const outlineOutdated = ref(false);
let outlineTimer: ReturnType<typeof setTimeout> | undefined;
let outlineRun = 0;

async function drawOutline() {
  const p = playbook.value;
  if (!p) return;
  if (Object.keys(clientErrors.value).length > 0) {
    outlineOutdated.value = true;
    return;
  }
  const run = ++outlineRun;
  const rendered = await renderPlaybook(p.id, toRequest(p.questions, answers.value));
  if (run !== outlineRun) return;
  if (rendered.kind !== 'ok') {
    outlineOutdated.value = true;
    return;
  }
  outlineOutdated.value = false;
  outline.value = describeChangeSet(rendered.value.steps, undefined, config.value, schema.value, {
    t: (key, values) => i18n.t(key, values),
    has: (key) => i18n.has(key),
    n: (value) => i18n.n(value),
    list: (items) => i18n.list(items),
    actorName: (id) => actors.value.find((a) => a.id === id)?.display_name,
    canApply: true,
  });
}
watch(
  [answers, playbook, config, schema],
  () => {
    clearTimeout(outlineTimer);
    outlineTimer = setTimeout(() => void drawOutline(), OUTLINE_DELAY_MS);
  },
  { deep: true },
);
onBeforeUnmount(() => clearTimeout(outlineTimer));

const labels = computed<DiffListLabels>(() => ({
  was: t('diff.was'),
  now: t('diff.now'),
  showDetails: (count) => t('diff.showDetails', { count }),
}));

// Submitting: render, then draft (or update) the change set and open it for review.
const busy = ref(false);
const submitFailed = ref<string>();
const summary = ref<HTMLElement>();

async function submit() {
  const p = playbook.value;
  if (!p || busy.value) return;
  submitted.value = true;
  submitFailed.value = undefined;
  const invalid = p.questions.filter((q) => clientErrors.value[q.id]);
  if (invalid.length > 1) {
    await nextTick();
    summary.value?.focus();
    return;
  }
  if (invalid.length === 1) {
    focusQuestion(invalid[0]!.id);
    return;
  }
  busy.value = true;
  try {
    const request = toRequest(p.questions, answers.value);
    const rendered = await renderPlaybook(p.id, request);
    if (rendered.kind !== 'ok') {
      const id = pointedQuestion(rendered.detail);
      if (rendered.reasonKey === 'playbook.answers_invalid' && id) {
        serverErrors.value = {
          ...serverErrors.value,
          [id]: rendered.title ?? t('setup.error.pattern'),
        };
        focusQuestion(id);
      } else if (rendered.reasonKey === 'playbook.not_found') {
        notFound.value = true;
      } else {
        submitFailed.value = rendered.title ?? t('setup.submitFailed');
      }
      return;
    }
    const draft = {
      title: rendered.value.title,
      steps: rendered.value.steps,
      source: {
        playbook_id: rendered.value.playbook_id,
        playbook_version: rendered.value.playbook_version,
        answers: request,
      },
    };
    let id = changeSetId.value;
    const answer = id
      ? await updateChangeSet(id, draft)
      : await createChangeSet(draft).then((created) => {
          id = created.id;
          return created.answer;
        });
    if (answer.kind !== 'applied' || !id) {
      submitFailed.value = (answer.kind === 'rejected' && answer.title) || t('setup.submitFailed');
      return;
    }
    await router.push({ name: 'change-set', params: { changeSetId: id } });
  } finally {
    busy.value = false;
  }
}

const submitLabel = computed(() =>
  canApplyChanges(me.value) ? t('setup.preview') : t('setup.sendForReview'),
);
</script>

<template>
  <NotFoundView v-if="notFound" />
  <SettingsLayout v-else :show-nav="Boolean(account)">
    <nav class="crumbs" :aria-label="t('changes.detail.breadcrumb')">
      <RouterLink :to="{ name: 'setup' }">{{ t('setup.heading') }}</RouterLink>
    </nav>
    <p v-if="failed" class="hint">{{ t('setup.loadFailed') }}</p>
    <p v-else-if="!playbook" class="hint" aria-busy="true">{{ t('setup.loading') }}</p>
    <template v-else>
      <h1 tabindex="-1">{{ playbook.name }}</h1>
      <p class="intro">{{ playbook.description }}</p>
      <div class="layout">
        <form class="form" novalidate @submit.prevent="submit">
          <div
            v-if="submitted && shownErrors.length > 1"
            ref="summary"
            class="error-summary"
            role="alert"
            tabindex="-1"
            aria-labelledby="playbook-errors"
          >
            <h2 id="playbook-errors">
              {{ t('setup.errorSummary', { count: shownErrors.length }) }}
            </h2>
            <ul>
              <li v-for="error in shownErrors" :key="error.id">
                <a :href="`#question-${error.id}`" @click.prevent="focusQuestion(error.id)">
                  {{ error.label }}
                </a>
                {{ ` ${error.text}` }}
              </li>
            </ul>
          </div>
          <PlaybookQuestion
            v-for="question in playbook.questions"
            :id="`question-${question.id}`"
            :key="question.id"
            :ref="
              (el) =>
                el
                  ? questionRefs.set(question.id, el as InstanceType<typeof PlaybookQuestion>)
                  : questionRefs.delete(question.id)
            "
            :question="question"
            :model-value="answers[question.id] ?? null"
            :error="errorFor(question.id)"
            @update:model-value="setAnswer(question.id, $event)"
          />
          <p v-if="submitFailed" class="failed" role="alert">{{ submitFailed }}</p>
          <div class="submit">
            <MbButton variant="highlight" type="submit" :busy="busy">{{ submitLabel }}</MbButton>
          </div>
        </form>
        <section class="outline" aria-labelledby="playbook-outline">
          <h2 id="playbook-outline">{{ t('setup.outline') }}</h2>
          <p class="outline-state" role="status">
            {{
              outlineOutdated
                ? t('setup.outlineOutdated')
                : outline
                  ? outline.summary
                  : t('setup.outlineLoading')
            }}
          </p>
          <MbDiffList
            v-if="outline"
            :sections="outline.sections"
            :labels="labels"
            :heading-level="3"
            proposed
            :class="{ outdated: outlineOutdated }"
          />
        </section>
      </div>
    </template>
  </SettingsLayout>
</template>

<style scoped>
.crumbs {
  margin-block-end: var(--mb-space-2);
  font-size: var(--mb-font-size-sm);
}

.intro,
.hint {
  max-inline-size: 44rem;
  margin-block: 0 var(--mb-space-6);
  color: var(--mb-color-text-muted);
}

.layout {
  container-type: inline-size;
  display: grid;
  gap: var(--mb-space-8);
}

@container (width >= 64rem) {
  .layout {
    grid-template-columns: 26rem minmax(0, 1fr);
    align-items: start;
  }
}

.form {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-5);
  max-inline-size: 30rem;
}

.error-summary {
  padding: var(--mb-space-3) var(--mb-space-4);
  border-inline-start: 3px solid var(--mb-color-danger);
  border-radius: var(--mb-radius-sm);
  background: var(--mb-color-danger-surface);
}

.error-summary h2 {
  margin: 0 0 var(--mb-space-2);
  font-size: var(--mb-font-size-base);
}

.error-summary ul {
  margin: 0;
  padding-inline-start: var(--mb-space-5);
}

.failed {
  margin: 0;
  color: var(--mb-color-danger);
  font-weight: 600;
}

.outline h2 {
  margin-block: 0 var(--mb-space-1);
  font-size: var(--mb-font-size-lg);
}

.outline-state {
  margin-block: 0 var(--mb-space-4);
  color: var(--mb-color-text-muted);
}

.outdated {
  opacity: 0.6;
}
</style>
