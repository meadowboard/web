import { announce, toast } from '@meadowboard/ui';
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
  type ComputedRef,
  type Ref,
} from 'vue';
import { useAccount } from '../connection/account.ts';
import { useMe } from '../connection/me.ts';
import {
  discardTimer,
  readTimer,
  startTimer,
  stopTimer,
  type WorkTimer,
} from '../connection/timer.ts';
import { deleteWorklog } from '../connection/worklogs.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { offerUndo } from '../undo.ts';
import { formatMinutes } from '../views/durations.ts';
import { localToday } from '../views/releases.ts';
import { useRecords, useServerEvents, type Item, type Project } from '../workspace/index.ts';

const MINUTE = 60_000;
/** A worklog holds at most a day, so a timer that ran for longer can't be logged. */
const MAX_MINUTES = 1440;
export const MAX_NOTE = 2000;

/** Undefined until the server answered: older servers have no timers, and guests get none. */
const timer = ref<WorkTimer | null>();
const now = ref(Date.now());
/** What the time went into, typed on the item's page and sent by whichever button stops it. */
const note = ref('');
const busy = ref(false);
/** Bumped when a timer's time was logged or taken back, so an open item reads its time again. */
const logged = shallowRef<{ itemId: string }>();
/** Answers can arrive out of order; only the newest request's counts. */
let request = 0;

async function refresh() {
  const mine = ++request;
  const answer = await readTimer();
  // Without an answer the last known timer stays: it keeps running on the server.
  if (mine !== request || answer === undefined) return;
  if (answer?.item_id !== timer.value?.item_id || answer?.started_at !== timer.value?.started_at)
    note.value = '';
  now.value = Date.now();
  timer.value = answer;
}

/**
 * Keeps the shared timer up to date, once for the whole app: read when the person is known, and
 * again on `timer.*` events, when the window regains focus and when the device is back online.
 */
export function useTimerSync(): void {
  if (!useAccount()) return;
  const me = useMe();
  const load = () => {
    if (me.value && me.value.role !== 'guest') void refresh();
  };
  watch(me, load, { immediate: true });
  useServerEvents('timer.', load);
  let clock: ReturnType<typeof setInterval> | undefined;
  const tick = () => (now.value = Date.now());
  onMounted(() => {
    // Often enough that a new minute shows soon after it began.
    clock = setInterval(tick, MINUTE / 6);
    window.addEventListener('focus', load);
    window.addEventListener('online', load);
  });
  onBeforeUnmount(() => {
    clearInterval(clock);
    window.removeEventListener('focus', load);
    window.removeEventListener('online', load);
  });
}

export interface RunningTimer {
  itemId: string;
  startedAt: string;
  /** Whole minutes since it started. */
  minutes: number;
  /** Whether it ran for more than a day, so its time can't be logged. */
  tooLong: boolean;
  /** Absent when this device doesn't have the item. */
  item?: Item;
  project?: Project;
  /** The item's reference, such as WEB-12. */
  reference?: string;
}

export interface Timer {
  /** Whether the server has timers for this person. */
  supported: ComputedRef<boolean>;
  running: ComputedRef<RunningTimer | undefined>;
  note: Ref<string>;
  busy: Readonly<Ref<boolean>>;
  logged: Readonly<Ref<{ itemId: string } | undefined>>;
  duration: (minutes: number) => string;
  /** Starts the timer on an item; one running elsewhere is stopped and logged first. */
  start: (itemId: string) => Promise<boolean>;
  /** Stops the timer and logs its time, with Undo. */
  stop: () => Promise<boolean>;
  /** Stops the timer without logging its time. */
  discard: () => Promise<boolean>;
}

/** The person's running timer, shared by every component, and what they can do with it. */
export function useTimer(): Timer {
  const { t, locale } = useI18n();
  const items = useRecords<Item>('item');
  const projects = useRecords<Project>('project');
  const duration = (minutes: number) => formatMinutes(minutes, formattingLocale(locale.value));

  const running = computed<RunningTimer | undefined>(() => {
    if (!timer.value) return undefined;
    const { item_id: itemId, started_at: startedAt } = timer.value;
    const elapsed = Math.max(0, now.value - Date.parse(startedAt));
    const item = items.value.find((i) => i.id === itemId);
    const project = item && projects.value.find((p) => p.id === item.project_id);
    return {
      itemId,
      startedAt,
      minutes: Math.floor(elapsed / MINUTE),
      tooLong: elapsed > MAX_MINUTES * MINUTE,
      item,
      project,
      reference: project && item?.number != null ? `${project.key}-${item.number}` : undefined,
    };
  });

  function refuse(reasonKey: string) {
    const known: Record<string, string> = {
      'problem.unreachable': 'worklog.unreachable',
      'timer.too_long': 'timer.tooLong',
      'timer.not_running': 'timer.notRunning',
      'project.archived': 'timer.archived',
    };
    toast(t(known[reasonKey] ?? 'timer.failed'), { kind: 'error' });
  }

  /** Runs one action at a time, and reads the timer again after it, whatever the answer. */
  async function exclusively(action: () => Promise<boolean>): Promise<boolean> {
    if (busy.value) return false;
    busy.value = true;
    try {
      const done = await action();
      await refresh();
      return done;
    } finally {
      busy.value = false;
    }
  }

  /** Stops the timer and logs its time. Returns what to tell and how to take it back. */
  async function stopAndLog() {
    const current = running.value;
    if (!current) return undefined;
    const { itemId, reference } = current;
    // The server rounds to the nearest minute and logs at least one.
    const minutes = Math.max(1, Math.round((Date.now() - Date.parse(current.startedAt)) / MINUTE));
    const { worklogId, result } = await stopTimer(itemId, {
      spentOn: localToday(new Date(current.startedAt)),
      note: note.value.trim().slice(0, MAX_NOTE),
    });
    if (result.kind === 'rejected') {
      refuse(result.reasonKey);
      return undefined;
    }
    timer.value = null;
    note.value = '';
    logged.value = { itemId };
    const undo = async () => {
      const undone = await deleteWorklog(worklogId);
      if (undone.kind === 'rejected') toast(t('worklog.deleteFailed'), { kind: 'error' });
      logged.value = { itemId };
    };
    return { itemId, reference, duration: duration(minutes), undo };
  }

  type Logged = NonNullable<Awaited<ReturnType<typeof stopAndLog>>>;
  const loggedMessage = (entry: Logged) =>
    entry.reference
      ? t('timer.loggedOn', { duration: entry.duration, item: entry.reference })
      : t('worklog.logged', { duration: entry.duration });

  return {
    supported: computed(() => timer.value !== undefined),
    running,
    note,
    busy,
    logged,
    duration,
    start: (itemId) =>
      exclusively(async () => {
        if (running.value?.itemId === itemId) return true;
        const previous = running.value ? await stopAndLog() : undefined;
        if (running.value) return false;
        const result = await startTimer(itemId);
        const started = result.kind === 'applied';
        if (previous) {
          const message = started
            ? t('timer.switched', {
                duration: previous.duration,
                item: previous.reference ?? t('timer.otherItem'),
              })
            : loggedMessage(previous);
          offerUndo(t, message, { undo: previous.undo });
        } else if (started) {
          announce(t('timer.started'));
        }
        if (result.kind === 'rejected') refuse(result.reasonKey);
        return started;
      }),
    stop: () =>
      exclusively(async () => {
        const entry = await stopAndLog();
        if (!entry) return false;
        offerUndo(t, loggedMessage(entry), { undo: entry.undo });
        return true;
      }),
    discard: () =>
      exclusively(async () => {
        if (!running.value) return false;
        const result = await discardTimer(running.value.itemId);
        if (result.kind === 'rejected') {
          refuse(result.reasonKey);
          return false;
        }
        timer.value = null;
        note.value = '';
        toast(t('timer.discarded'));
        return true;
      }),
  };
}

/** For tests: forget the timer. */
export function resetTimerForTests(): void {
  request += 1;
  timer.value = undefined;
  note.value = '';
  busy.value = false;
  logged.value = undefined;
}
