<script setup lang="ts">
import { MbDialog } from '@meadowboard/ui';
import { computed, onBeforeUnmount, onMounted, ref, useId } from 'vue';
import { useRoute, useRouter, type RouteLocationRaw } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { isApple, isTyping } from '../undo.ts';
import { useCommand } from '../commands.ts';
import { shortcutsOpen, singleKeyShortcuts } from './state.ts';

const { t } = useI18n();
const router = useRouter();
const route = useRoute();
const id = useId();

useCommand({
  id: 'shortcuts',
  label: 'shortcuts.title',
  keys: { shown: '?', aria: '?', single: true },
  run: () => (shortcutsOpen.value = true),
});

/** `G` then one of these keys goes to a page. Letters follow the layout; they are not translated. */
const GO_TO: { key: string; label: string; to: RouteLocationRaw }[] = [
  { key: 'I', label: 'shortcuts.goInbox', to: { name: 'inbox' } },
  { key: 'M', label: 'shortcuts.goHome', to: { name: 'home' } },
  { key: 'R', label: 'shortcuts.goChanges', to: { name: 'changes' } },
  { key: 'P', label: 'shortcuts.goProjects', to: { name: 'projects' } },
  { key: 'A', label: 'shortcuts.goPeople', to: { name: 'team' } },
  { key: 'S', label: 'shortcuts.goSettings', to: { name: 'members' } },
];

/** `V` then one of these keys shows the current project in that layout. */
const VIEWS: { key: string; label: string; route: string }[] = [
  { key: 'L', label: 'views.list', route: 'project' },
  { key: 'B', label: 'views.board', route: 'board' },
  { key: 'T', label: 'views.table', route: 'table' },
  { key: 'I', label: 'views.timeline', route: 'timeline' },
  { key: 'C', label: 'views.calendar', route: 'calendar' },
];

/** The project on screen, whose layouts `V` switches between. */
const projectKey = computed(() =>
  typeof route.params.projectKey === 'string' ? route.params.projectKey : undefined,
);

const ctrl = isApple ? '⌘' : 'Ctrl';
type Row = { keys: string[][]; label: string; values?: Record<string, string> };
/** Each row: one or more alternatives, each a sequence of keys pressed together or in turn. */
const sections = computed<{ title: string; rows: Row[] }[]>(() => [
  {
    title: 'shortcuts.section.anywhere',
    rows: [
      { keys: [[`${ctrl}+K`]], label: 'shortcuts.palette' },
      { keys: [['/']], label: 'shortcuts.search' },
      { keys: [['C']], label: 'shortcuts.newItem' },
      ...GO_TO.map((go) => ({ keys: [['G', go.key]], label: go.label })),
      { keys: [[`${ctrl}+Z`]], label: 'shortcuts.undo' },
      { keys: [[`${ctrl}+Shift+Z`]], label: 'shortcuts.redo' },
      { keys: [['F6'], ['Shift+F6']], label: 'shortcuts.regions' },
      { keys: [['[']], label: 'shortcuts.sidebar' },
      { keys: [['?']], label: 'shortcuts.help' },
    ],
  },
  {
    title: 'shortcuts.section.lists',
    rows: [
      { keys: [['J'], ['K']], label: 'shortcuts.list.nextPrevious' },
      { keys: [['Home'], ['End']], label: 'shortcuts.list.firstLast' },
      { keys: [['Space']], label: 'shortcuts.list.peek' },
      { keys: [['Alt+↑'], ['Alt+↓']], label: 'shortcuts.list.move' },
      { keys: [['Alt+Shift+↑'], ['Alt+Shift+↓']], label: 'shortcuts.list.moveToEnd' },
      { keys: [['X']], label: 'shortcuts.list.select' },
      { keys: [['Shift+↑'], ['Shift+↓']], label: 'shortcuts.list.extend' },
      { keys: [[`${ctrl}+A`]], label: 'shortcuts.list.selectAll' },
      { keys: [['S'], ['A'], ['P'], ['L']], label: 'shortcuts.list.properties' },
      { keys: [['I']], label: 'shortcuts.item.assignToMe' },
      { keys: [['Shift+C'], ['Shift+M']], label: 'shortcuts.list.cycleMove' },
      { keys: [[isApple ? '⌫' : 'Backspace']], label: 'shortcuts.list.archive' },
      { keys: [['E']], label: 'shortcuts.list.rename' },
      { keys: [['D']], label: 'shortcuts.list.due' },
      { keys: [['F']], label: 'shortcuts.list.filter' },
      { keys: [['Shift+F']], label: 'shortcuts.list.clearFilters' },
      { keys: [[`${ctrl}+C`], [`${ctrl}+Shift+C`]], label: 'shortcuts.list.copy' },
      ...VIEWS.map((view) => ({
        keys: [['V', view.key]],
        label: 'shortcuts.list.layout',
        values: { layout: t(view.label) },
      })),
    ],
  },
  {
    title: 'shortcuts.section.search',
    rows: [
      { keys: [['↓']], label: 'shortcuts.search.enter' },
      { keys: [['J'], ['K']], label: 'shortcuts.search.nextPrevious' },
      { keys: [['Home'], ['End']], label: 'shortcuts.search.firstLast' },
      { keys: [['Space']], label: 'shortcuts.search.peek' },
      { keys: [['/']], label: 'shortcuts.search.field' },
    ],
  },
  {
    title: 'shortcuts.section.board',
    rows: [
      { keys: [['J'], ['K']], label: 'shortcuts.board.nextPrevious' },
      { keys: [['←'], ['→']], label: 'shortcuts.board.column' },
      { keys: [['Space']], label: 'shortcuts.board.peek' },
      { keys: [['Alt+↑'], ['Alt+↓']], label: 'shortcuts.board.move' },
      { keys: [['Alt+Shift+↑'], ['Alt+Shift+↓']], label: 'shortcuts.board.moveToEnd' },
      { keys: [['Alt+←'], ['Alt+→']], label: 'shortcuts.board.moveColumn' },
      { keys: [['S']], label: 'shortcuts.board.status' },
      { keys: [['X']], label: 'shortcuts.board.select' },
      { keys: [['Shift+↑'], ['Shift+↓']], label: 'shortcuts.list.extend' },
      { keys: [[`${ctrl}+A`]], label: 'shortcuts.list.selectAll' },
      { keys: [['A'], ['P'], ['L']], label: 'shortcuts.board.properties' },
      { keys: [['Shift+C'], ['Shift+M']], label: 'shortcuts.list.cycleMove' },
      { keys: [['E']], label: 'shortcuts.board.rename' },
      { keys: [['D']], label: 'shortcuts.board.due' },
      { keys: [['I']], label: 'shortcuts.item.assignToMe' },
      { keys: [[isApple ? '⌫' : 'Backspace']], label: 'shortcuts.board.archive' },
      { keys: [[`${ctrl}+C`], [`${ctrl}+Shift+C`]], label: 'shortcuts.list.copy' },
    ],
  },
  {
    title: 'shortcuts.section.table',
    rows: [
      { keys: [['J'], ['K']], label: 'shortcuts.table.nextPrevious' },
      { keys: [['Home'], ['End']], label: 'shortcuts.table.firstLast' },
      { keys: [['X']], label: 'shortcuts.list.select' },
      { keys: [['Shift+↑'], ['Shift+↓']], label: 'shortcuts.list.extend' },
      { keys: [[`${ctrl}+A`]], label: 'shortcuts.list.selectAll' },
      { keys: [['S'], ['A'], ['P'], ['L']], label: 'shortcuts.list.properties' },
      { keys: [['Shift+C'], ['Shift+M']], label: 'shortcuts.list.cycleMove' },
      { keys: [['E']], label: 'shortcuts.list.rename' },
      { keys: [['D']], label: 'shortcuts.list.due' },
      { keys: [['I']], label: 'shortcuts.item.assignToMe' },
      { keys: [[isApple ? '⌫' : 'Backspace']], label: 'shortcuts.table.archive' },
      { keys: [[`${ctrl}+C`], [`${ctrl}+Shift+C`]], label: 'shortcuts.list.copy' },
    ],
  },
  {
    title: 'shortcuts.section.item',
    rows: [
      { keys: [['J'], ['K']], label: 'shortcuts.item.nextPrevious' },
      { keys: [['E']], label: 'shortcuts.item.title' },
      { keys: [[`${ctrl}+Shift+E`]], label: 'shortcuts.item.description' },
      { keys: [['M']], label: 'shortcuts.item.comment' },
      { keys: [['S']], label: 'shortcuts.item.status' },
      { keys: [['A']], label: 'shortcuts.item.assignee' },
      { keys: [['I']], label: 'shortcuts.item.assignToMe' },
      { keys: [['P']], label: 'shortcuts.item.priority' },
      { keys: [['L']], label: 'shortcuts.item.labels' },
      { keys: [['D']], label: 'shortcuts.item.due' },
      { keys: [['Shift+C']], label: 'shortcuts.item.cycle' },
      { keys: [['Shift+M']], label: 'shortcuts.item.move' },
      { keys: [['Shift+P']], label: 'shortcuts.item.provenance' },
    ],
  },
  {
    title: 'shortcuts.section.review',
    rows: [
      { keys: [['J'], ['K']], label: 'shortcuts.review.nextPrevious' },
      { keys: [['Y']], label: 'shortcuts.review.approve' },
      { keys: [['N']], label: 'shortcuts.review.reject' },
      { keys: [['E']], label: 'shortcuts.review.editApprove' },
      { keys: [['X']], label: 'shortcuts.review.select' },
      { keys: [['O']], label: 'shortcuts.review.open' },
      { keys: [['Z']], label: 'shortcuts.review.undo' },
    ],
  },
  {
    title: 'shortcuts.section.inbox',
    rows: [
      { keys: [['J'], ['K']], label: 'shortcuts.inbox.nextPrevious' },
      { keys: [['U']], label: 'shortcuts.inbox.readUnread' },
      { keys: [['Shift+U']], label: 'shortcuts.inbox.markAllRead' },
      { keys: [['H']], label: 'shortcuts.inbox.snooze' },
      { keys: [['E'], [isApple ? '⌫' : 'Backspace']], label: 'shortcuts.inbox.archive' },
    ],
  },
  {
    title: 'shortcuts.section.changeSets',
    rows: [
      { keys: [['J'], ['K']], label: 'shortcuts.changeSet.nextPrevious' },
      { keys: [['R']], label: 'shortcuts.changeSet.preview' },
      { keys: [['A']], label: 'shortcuts.changeSet.apply' },
      { keys: [['D']], label: 'shortcuts.changeSet.discard' },
    ],
  },
]);

/**
 * A `G` or `V` waiting for its second key; the hint shows after a short pause, so it can be
 * learnt.
 */
const pending = ref<'go' | 'view'>();
const hint = ref(false);
let hintTimer: ReturnType<typeof setTimeout> | undefined;
let endTimer: ReturnType<typeof setTimeout> | undefined;
function endSequence() {
  pending.value = undefined;
  hint.value = false;
  clearTimeout(hintTimer);
  clearTimeout(endTimer);
}

/** True when nothing should take single keys: a field, an open dialog, menu or sheet. */
function busy(event: KeyboardEvent): boolean {
  return (
    isTyping(event.target) ||
    Boolean(document.querySelector('dialog[open], [role="menu"], [popover]'))
  );
}

function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  if (pending.value) {
    const sequence = pending.value;
    const key = event.key.toUpperCase();
    endSequence();
    // The key after G or V belongs to the sequence, even when it goes nowhere.
    event.preventDefault();
    if (event.shiftKey) return;
    if (sequence === 'go') {
      const go = GO_TO.find((g) => g.key === key);
      if (go) void router.push(go.to);
    } else {
      const view = VIEWS.find((v) => v.key === key);
      if (view && projectKey.value)
        void router.push({ name: view.route, params: { projectKey: projectKey.value } });
    }
    return;
  }
  if (event.repeat || !singleKeyShortcuts.value || busy(event)) return;
  if (event.key === '?') {
    event.preventDefault();
    shortcutsOpen.value = true;
  } else if (event.key === '/') {
    event.preventDefault();
    void router.push({ name: 'search' });
  } else if (
    (event.key === 'g' ||
      event.key === 'G' ||
      ((event.key === 'v' || event.key === 'V') && projectKey.value)) &&
    !event.shiftKey
  ) {
    event.preventDefault();
    pending.value = event.key.toLowerCase() === 'g' ? 'go' : 'view';
    hintTimer = setTimeout(() => (hint.value = true), 400);
    endTimer = setTimeout(endSequence, 1500);
  }
}
onMounted(() => document.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown);
  endSequence();
});
</script>

<template>
  <div v-if="hint" class="sequence-hint" role="status">
    <p class="sequence-title">
      {{ t(pending === 'view' ? 'shortcuts.showAs' : 'shortcuts.goTo') }}
    </p>
    <ul>
      <li v-for="next in pending === 'view' ? VIEWS : GO_TO" :key="next.key">
        <kbd translate="no">{{ next.key }}</kbd> {{ t(next.label) }}
      </li>
    </ul>
  </div>
  <MbDialog
    v-if="shortcutsOpen"
    v-model:open="shortcutsOpen"
    :title="t('shortcuts.title')"
    :close-label="t('shortcuts.close')"
  >
    <section
      v-for="(section, index) in sections"
      :key="section.title"
      :aria-labelledby="`${id}-${index}`"
      class="section"
    >
      <h3 :id="`${id}-${index}`">{{ t(section.title) }}</h3>
      <dl>
        <div v-for="row in section.rows" :key="row.label + row.keys.join()" class="row">
          <dt>{{ t(row.label, row.values) }}</dt>
          <dd translate="no">
            <template v-for="(alternative, a) in row.keys" :key="a">
              <span v-if="a > 0" class="or">/</span>
              <template v-for="(key, k) in alternative" :key="k">
                <span v-if="k > 0" class="then">{{ t('shortcuts.then') }}</span>
                <kbd>{{ key }}</kbd>
              </template>
            </template>
          </dd>
        </div>
      </dl>
    </section>
  </MbDialog>
</template>

<style scoped>
.section + .section {
  margin-block-start: var(--mb-space-5);
}

h3 {
  margin-block: 0 var(--mb-space-2);
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

dl {
  margin: 0;
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-1) var(--mb-space-4);
  padding-block: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-hairline);
}

dt {
  font-size: var(--mb-font-size-sm);
}

dd {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-1);
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
}

kbd {
  min-inline-size: 1.25rem;
  padding-block: 0.125rem;
  padding-inline: var(--mb-space-2);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-sm);
  background-color: var(--mb-color-surface);
  color: var(--mb-color-text);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
  text-align: center;
}

.sequence-hint {
  position: fixed;
  inset-block-end: calc(var(--mb-space-6) + env(safe-area-inset-bottom));
  inset-inline: 0;
  z-index: 20;
  box-sizing: border-box;
  inline-size: max-content;
  max-inline-size: calc(100% - 2 * var(--mb-space-4));
  margin-inline: auto;
  padding: var(--mb-space-3) var(--mb-space-4);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-overlay);
  box-shadow: var(--mb-shadow-2);
  color: var(--mb-color-text);
  font-size: var(--mb-font-size-sm);
}

.sequence-title {
  margin: 0 0 var(--mb-space-2);
  font-weight: 600;
}

.sequence-hint ul {
  display: grid;
  gap: var(--mb-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}

@media (forced-colors: active) {
  kbd,
  .sequence-hint {
    border-color: CanvasText;
  }
}
</style>
