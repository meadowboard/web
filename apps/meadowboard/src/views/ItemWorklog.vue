<script setup lang="ts">
import { announce, MbButton } from '@meadowboard/ui';
import { computed, nextTick, ref, useId, watch } from 'vue';
import { useAccount } from '../connection/account.ts';
import { useMe } from '../connection/me.ts';
import { deleteWorklog, logWork, readWorklogs, type Worklog } from '../connection/worklogs.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import ItemTimer from '../timer/ItemTimer.vue';
import { useTimer } from '../timer/timer.ts';
import { useRecords, useServerEvents, type Actor } from '../workspace/index.ts';
import { formatMinutes } from './durations.ts';
import { formatDay, localToday } from './releases.ts';

/**
 * The time logged on an item: its total, each entry (latest day first) and a form to log more.
 * Worklogs are not synced, so they are read from the server; without one, nothing shows.
 */
const props = defineProps<{ itemId: string; readOnly?: boolean }>();
const i18n = useI18n();
const { t, locale } = i18n;
const id = useId();
const account = useAccount();
const me = useMe();

const actors = useRecords<Actor>('actor');
const actorName = (actorId: string) =>
  actors.value.find((actor) => actor.id === actorId)?.display_name ?? t('worklog.someone');
const duration = (minutes: number) => formatMinutes(minutes, formattingLocale(locale.value));

const loaded = ref(false);
const worklogs = ref<Worklog[]>([]);
const total = ref(0);
const nextCursor = ref<string | null>(null);

async function load(itemId: string) {
  const page = await readWorklogs(itemId);
  if (itemId !== props.itemId) return;
  loaded.value = Boolean(page);
  if (!page) return;
  worklogs.value = page.worklogs;
  total.value = page.totalMinutes;
  nextCursor.value = page.nextCursor;
}

async function loadMore() {
  if (!nextCursor.value) return;
  const page = await readWorklogs(props.itemId, nextCursor.value);
  if (!page) {
    announce(t('worklog.moreFailed'));
    return;
  }
  const known = new Set(worklogs.value.map((w) => w.id));
  worklogs.value = [...worklogs.value, ...page.worklogs.filter((w) => !known.has(w.id))];
  nextCursor.value = page.nextCursor;
}

// Logging time.
const formOpen = ref(false);
const hours = ref<string | number>('');
const minutes = ref<string | number>('');
const day = ref(localToday());
const note = ref('');
const durationError = ref<string>();
const problem = ref<string>();
const saving = ref(false);
const hoursField = ref<HTMLInputElement>();
/** One entry is at most a day (specs/mutations/logWork.md). */
const MAX_MINUTES = 1440;
const MAX_NOTE = 2000;

watch(
  () => props.itemId,
  (itemId) => {
    loaded.value = false;
    worklogs.value = [];
    formOpen.value = false;
    if (account) void load(itemId);
  },
  { immediate: true },
);

// Time logged elsewhere (the timer, another device, an assistant) shows up here too, unless the
// person has opened more than the first page, which reading it again would close.
const reload = () => {
  if (account && loaded.value && worklogs.value.length <= 50) void load(props.itemId);
};
useServerEvents('worklog.', reload);
const { logged } = useTimer();
watch(logged, (change) => {
  if (change?.itemId === props.itemId) reload();
});

/** Whose time an entry is, the day, and who logged it when that was someone else. */
function entryText(worklog: Worklog) {
  const spentBy = worklog.spent_by_actor_id ?? worklog.actor_id;
  const day = formatDay(i18n, worklog.spent_on);
  return spentBy === worklog.actor_id
    ? t('worklog.entry', { name: actorName(spentBy), day })
    : t('worklog.entryBy', { name: actorName(spentBy), day, by: actorName(worklog.actor_id) });
}

async function openForm() {
  formOpen.value = true;
  hours.value = minutes.value = note.value = '';
  day.value = localToday();
  durationError.value = problem.value = undefined;
  await nextTick();
  hoursField.value?.focus();
}

const whole = (value: string | number) => (String(value).trim() === '' ? 0 : Number(value));

async function submit() {
  if (saving.value) return;
  const h = whole(hours.value);
  const m = whole(minutes.value);
  const spent = h * 60 + m;
  durationError.value =
    !Number.isInteger(h) || !Number.isInteger(m) || h < 0 || m < 0 || spent < 1
      ? t('worklog.error.duration')
      : spent > MAX_MINUTES
        ? t('worklog.error.tooLong')
        : undefined;
  if (durationError.value) {
    hoursField.value?.focus();
    return;
  }
  saving.value = true;
  problem.value = undefined;
  const result = await logWork(props.itemId, {
    minutes: spent,
    spentOn: day.value || localToday(),
    note: note.value.trim().slice(0, MAX_NOTE),
  });
  saving.value = false;
  if (result.kind === 'rejected') {
    problem.value = t(
      result.reasonKey === 'problem.unreachable' ? 'worklog.unreachable' : 'worklog.failed',
    );
    return;
  }
  formOpen.value = false;
  announce(t('worklog.logged', { duration: duration(spent) }));
  await load(props.itemId);
  await nextTick();
  document.getElementById(`${id}-toggle`)?.focus();
}

// Deleting: the person who logged it, the one it was logged for, or an owner or admin.
const isAdmin = computed(() => me.value?.role === 'owner' || me.value?.role === 'admin');
/** Guests can't log time (specs/mutations/logWork.md). */
const canLog = computed(() => !props.readOnly && me.value?.role !== 'guest');
const canDelete = (worklog: Worklog) =>
  !props.readOnly &&
  (worklog.actor_id === account?.account.actorId ||
    worklog.on_behalf_of_actor_id === account?.account.actorId ||
    isAdmin.value);

async function remove(worklog: Worklog) {
  const result = await deleteWorklog(worklog.id);
  if (result.kind === 'rejected') {
    problem.value = t(
      result.reasonKey === 'problem.unreachable' ? 'worklog.unreachable' : 'worklog.deleteFailed',
    );
    return;
  }
  problem.value = undefined;
  announce(t('worklog.deleted', { duration: duration(worklog.minutes) }));
  await load(props.itemId);
  await nextTick();
  document.getElementById(`${id}-heading`)?.focus();
}
</script>

<template>
  <section v-if="loaded" class="worklog" data-worklog :aria-labelledby="`${id}-heading`">
    <h3 :id="`${id}-heading`" tabindex="-1">
      {{ t('worklog.heading') }}
      <span class="total">{{ duration(total) }}</span>
    </h3>
    <ul v-if="worklogs.length > 0" class="entries">
      <li v-for="worklog in worklogs" :key="worklog.id" :data-worklog="worklog.id">
        <span class="entry-main">
          <span class="minutes">{{ duration(worklog.minutes) }}</span>
          <span class="who">{{ entryText(worklog) }}</span>
        </span>
        <span v-if="worklog.note" class="note">{{ worklog.note }}</span>
        <MbButton
          v-if="canDelete(worklog)"
          variant="quiet"
          size="sm"
          class="delete"
          :aria-label="
            t('worklog.deleteLabel', {
              duration: duration(worklog.minutes),
              day: formatDay(i18n, worklog.spent_on),
            })
          "
          @click="remove(worklog)"
          >{{ t('worklog.delete') }}</MbButton
        >
      </li>
    </ul>
    <MbButton v-if="nextCursor" variant="quiet" size="sm" data-worklog-more @click="loadMore">{{
      t('worklog.more')
    }}</MbButton>
    <p v-if="problem && !formOpen" class="problem" role="alert">{{ problem }}</p>
    <template v-if="canLog">
      <div class="log-actions">
        <ItemTimer :item-id="itemId" />
        <MbButton
          :id="`${id}-toggle`"
          variant="quiet"
          size="sm"
          :aria-expanded="formOpen"
          :aria-controls="`${id}-form`"
          data-worklog-toggle
          @click="formOpen ? (formOpen = false) : openForm()"
          >{{ t('worklog.log') }}</MbButton
        >
      </div>
      <form v-show="formOpen" :id="`${id}-form`" class="form" novalidate @submit.prevent="submit">
        <fieldset class="duration">
          <legend>{{ t('worklog.duration') }}</legend>
          <div class="part">
            <label :for="`${id}-hours`">{{ t('worklog.hours') }}</label>
            <input
              :id="`${id}-hours`"
              ref="hoursField"
              v-model="hours"
              type="number"
              inputmode="numeric"
              min="0"
              max="24"
              step="1"
              :aria-invalid="durationError ? 'true' : undefined"
              :aria-describedby="durationError ? `${id}-duration-error` : undefined"
              data-worklog-hours
            />
          </div>
          <div class="part">
            <label :for="`${id}-minutes`">{{ t('worklog.minutes') }}</label>
            <input
              :id="`${id}-minutes`"
              v-model="minutes"
              type="number"
              inputmode="numeric"
              min="0"
              max="59"
              step="1"
              :aria-invalid="durationError ? 'true' : undefined"
              :aria-describedby="durationError ? `${id}-duration-error` : undefined"
              data-worklog-minutes
            />
          </div>
          <p v-if="durationError" :id="`${id}-duration-error`" class="error">
            {{ durationError }}
          </p>
        </fieldset>
        <div class="part">
          <label :for="`${id}-day`">{{ t('worklog.day') }}</label>
          <input :id="`${id}-day`" v-model="day" type="date" data-worklog-day />
        </div>
        <div class="part">
          <label :for="`${id}-note`">{{ t('worklog.note') }}</label>
          <textarea
            :id="`${id}-note`"
            v-model="note"
            rows="2"
            :maxlength="MAX_NOTE"
            :aria-describedby="`${id}-note-help`"
            data-worklog-note
          ></textarea>
          <p :id="`${id}-note-help`" class="hint">{{ t('worklog.noteHelp') }}</p>
        </div>
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
        <div class="actions">
          <MbButton type="submit" size="sm" :disabled="saving">{{ t('worklog.save') }}</MbButton>
          <MbButton variant="quiet" size="sm" @click="formOpen = false">{{
            t('worklog.cancel')
          }}</MbButton>
        </div>
      </form>
    </template>
  </section>
</template>

<style scoped>
.worklog {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--mb-space-2);
  margin-block-start: var(--mb-space-4);
}

h3 {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--mb-space-2);
  margin: 0;
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

.total {
  color: var(--mb-color-text-muted);
  font-weight: 500;
}

.entries {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
  align-self: stretch;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--mb-font-size-sm);
}

.entries li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 var(--mb-space-2);
  padding-block: var(--mb-space-1);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.entry-main {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--mb-space-2);
}

.minutes {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.who,
.note {
  color: var(--mb-color-text-muted);
}

.note {
  flex-basis: 100%;
  overflow-wrap: anywhere;
}

.delete {
  margin-inline-start: auto;
}

.log-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
  align-self: stretch;
}

.form {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-2);
  align-self: stretch;
}

.duration {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
  margin: 0;
  padding: 0;
  border: 0;
}

.duration legend {
  margin-block-end: var(--mb-space-1);
  padding: 0;
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

.part {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
  font-size: var(--mb-font-size-sm);
}

.duration input {
  inline-size: 5rem;
}

input,
textarea {
  /* 16px or more, so iOS doesn't zoom in on focus. */
  font-size: max(1rem, 16px);
}

textarea {
  box-sizing: border-box;
  inline-size: 100%;
  font-family: inherit;
  resize: vertical;
}

input:focus-visible,
textarea:focus-visible,
h3:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

input[aria-invalid='true'] {
  border-color: var(--mb-color-danger);
}

.hint {
  margin: 0;
  color: var(--mb-color-text-muted);
}

.error {
  flex-basis: 100%;
  margin: 0;
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
}

.problem {
  margin: 0;
  padding-inline-start: var(--mb-space-2);
  border-inline-start: 3px solid var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
}

.actions {
  display: flex;
  gap: var(--mb-space-2);
}
</style>
