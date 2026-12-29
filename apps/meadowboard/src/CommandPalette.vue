<script setup lang="ts">
import { projectHome } from './views/project-home.ts';
import {
  MbCombobox,
  MbDialog,
  MbIcon,
  type ComboboxModifiers,
  type ComboboxOption,
  type IconName,
} from '@meadowboard/ui';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter, type RouteLocationRaw } from 'vue-router';
import { useTimer } from './timer/timer.ts';
import { useI18n } from './i18n/index.ts';
import { formattingLocale } from './i18n/locales.ts';
import {
  compareRank,
  useRecords,
  type Actor,
  type Cycle,
  type Item,
  type Label,
  type Project,
  type Release,
  type Status,
} from './workspace/index.ts';
import { routeOfView, useRecent } from './recent.ts';
import { availableCommands, findCommand, selectionSize, type Command } from './commands.ts';
import { singleKeyShortcuts } from './shortcuts/state.ts';
import { isKnownKind } from './views/actors.ts';
import ActorAvatar from './views/ActorAvatar.vue';
import StatusGlyph from './views/StatusGlyph.vue';
import { useMediaQuery } from './views/peek.ts';
import { statusName } from './views/status-name.ts';

/** Route names and heading keys of the setup and settings pages. */
const SETTINGS_PAGES: [string, string][] = [
  ['changes', 'changes.heading'],
  ['setup', 'setup.heading'],
  ['fields', 'fields.heading'],
  ['automations', 'automations.heading'],
  ['general', 'general.heading'],
  ['members', 'members.heading'],
  ['agents', 'agents.heading'],
  ['apps', 'apps.heading'],
  ['models', 'models.heading'],
  ['signInProviders', 'sso.heading'],
  ['export', 'transfer.heading'],
  ['erasure', 'erasure.heading'],
  ['preferences', 'preferences.heading'],
];

/** At most this many items are listed, so the list stays short enough to scan. */
const MAX_ITEMS = 20;

const i18n = useI18n();
const { t } = i18n;
const router = useRouter();
const route = useRoute();

const projects = useRecords<Project>('project');
const items = useRecords<Item>('item');
const statuses = useRecords<Status>('status');
const actors = useRecords<Actor>('actor');
const labels = useRecords<Label>('label');
const cycles = useRecords<Cycle>('cycle');
const releases = useRecords<Release>('release');

/** Shown first while nothing is typed. */
const recent = useRecent(5);

const open = ref(false);
const query = ref('');

const isApple = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '');
const shortcut = isApple ? '⌘ K' : 'Ctrl K';

type Glyph =
  | { kind: 'status'; category: string }
  | { kind: 'actor'; actor: Actor }
  | { kind: 'icon'; name: IconName };

interface Target extends ComboboxOption {
  /** Where choosing it goes, or what it runs. */
  to?: RouteLocationRaw;
  /** For an item: its list with the item in the panel beside it (Shift+Enter). */
  peek?: RouteLocationRaw;
  run?: () => void;
  /** A command that needs a value: choosing it lists the values instead of running it. */
  command?: Command;
  glyph?: Glyph;
}

/** The command whose values are listed, after choosing a command that needs one. */
const step = shallowRef<Command>();
/** Set when the "N items" chip was removed: the palette then ignores the selection. */
const selectionDropped = ref(false);
/** How many selected items the palette acts on. */
const selectionCount = computed(() => (selectionDropped.value ? 0 : selectionSize()));

/**
 * A query may start with a prefix that narrows it to one kind: `>` commands, `#` labels, `@`
 * people and agents, `:` projects. Prefixes are punctuation, the same in every language.
 */
const PREFIXES = { '>': 'commands', '#': 'labels', '@': 'actors', ':': 'projects' } as const;
type Scope = (typeof PREFIXES)[keyof typeof PREFIXES] | 'all';

const scope = computed<Scope | 'values'>(() =>
  step.value
    ? 'values'
    : (PREFIXES[query.value.trimStart().charAt(0) as keyof typeof PREFIXES] ?? 'all'),
);
/** What was typed, without the prefix. */
const text = computed(() => {
  const trimmed = query.value.trim();
  return scope.value === 'all' || scope.value === 'values' ? trimmed : trimmed.slice(1).trim();
});

function itemLabel(item: Item, project: Project): string {
  return item.number != null
    ? t('palette.itemLabel', { ref: `${project.key}-${item.number}`, title: item.title })
    : item.title;
}

const needle = computed(() => text.value.toLocaleLowerCase(i18n.locale.value));

function matches(value: string): boolean {
  return value.toLocaleLowerCase(i18n.locale.value).includes(needle.value);
}

const statusById = computed(() => new Map(statuses.value.map((status) => [status.id, status])));

function itemTarget(id: string, item: Item, project: Project): Target {
  const status = statusById.value.get(item.status_id);
  return {
    id,
    label: itemLabel(item, project),
    description: t('palette.kind.item', {
      project: project.name,
      status: statusName(i18n, status),
    }),
    to: { name: 'item', params: { projectKey: project.key, itemId: item.id } },
    peek: { name: 'project', params: { projectKey: project.key }, query: { peek: item.id } },
    glyph: { kind: 'status', category: status?.category ?? 'todo' },
  };
}

const grouped = (targets: Target[], group: string) =>
  targets.map((target) => ({ ...target, group }));

const commandTargets = computed<Target[]>(() =>
  availableCommands()
    // Commands on the selection first; none while the selection is set aside.
    .filter((command) => !command.onSelection || selectionCount.value > 0)
    .filter((command) => !command.values || command.values().length > 0)
    .toSorted((a, b) => Number(Boolean(b.onSelection)) - Number(Boolean(a.onSelection)))
    .map((command) => ({ command, label: t(command.label) }))
    .filter(({ label }) => matches(label))
    .map(({ command, label }) => {
      const keys =
        command.keys && (!command.keys.single || singleKeyShortcuts.value)
          ? command.keys
          : undefined;
      return {
        id: `command:${command.id}`,
        label,
        shortcut: keys?.shown,
        keyshortcuts: keys?.aria,
        run: command.values ? undefined : () => command.run(),
        command: command.values ? command : undefined,
        glyph: command.icon ? { kind: 'icon', name: command.icon } : undefined,
      } satisfies Target;
    }),
);

const projectTargets = computed<Target[]>(() => {
  const collator = new Intl.Collator(formattingLocale(i18n.locale.value));
  return projects.value
    .filter((project) => !project.archived_at)
    .filter((project) => matches(project.name) || matches(project.key))
    .toSorted((a, b) => collator.compare(a.name, b.name))
    .map((project) => ({
      id: `project:${project.id}`,
      label: project.name,
      description: t('palette.kind.project', { key: project.key }),
      to: projectHome(project),
      glyph: { kind: 'icon', name: 'project' },
    }));
});

const actorTargets = computed<Target[]>(() => {
  const collator = new Intl.Collator(formattingLocale(i18n.locale.value));
  return actors.value
    .filter((actor) => !actor.erased && matches(actor.display_name))
    .toSorted((a, b) => collator.compare(a.display_name, b.display_name))
    .map((actor) => ({
      id: `actor:${actor.id}`,
      label: actor.display_name,
      description: isKnownKind(actor.kind) ? t(`team.kind.${actor.kind}`) : undefined,
      to: { name: 'actor', params: { actorId: actor.id } },
      glyph: { kind: 'actor', actor },
    }));
});

/** Labels, each leading to its project's list filtered to it. */
const labelTargets = computed<Target[]>(() => {
  const collator = new Intl.Collator(formattingLocale(i18n.locale.value));
  const projectById = new Map(
    projects.value
      .filter((project) => !project.archived_at)
      .map((project) => [project.id, project]),
  );
  return labels.value
    .flatMap((label) => {
      const project = projectById.get(label.project_id);
      return project && matches(label.name) ? [{ label, project }] : [];
    })
    .toSorted(
      (a, b) =>
        collator.compare(a.label.name, b.label.name) ||
        collator.compare(a.project.name, b.project.name),
    )
    .map(({ label, project }) => ({
      id: `label:${label.id}`,
      label: label.name,
      description: t('palette.kind.label', { project: project.name }),
      to: { name: 'project', params: { projectKey: project.key }, query: { label: label.id } },
      glyph: { kind: 'icon', name: 'label' },
    }));
});

/**
 * Cycles and releases of open projects, found by typing their name. A cycle leads to its
 * project's list filtered to it, a release to the Releases page with focus on it.
 */
const planTargets = computed<Target[]>(() => {
  if (!needle.value) return [];
  const collator = new Intl.Collator(formattingLocale(i18n.locale.value));
  const projectById = new Map(
    projects.value
      .filter((project) => !project.archived_at)
      .map((project) => [project.id, project]),
  );
  const found = [
    ...cycles.value.map((cycle) => ({ kind: 'cycle' as const, record: cycle })),
    ...releases.value.map((release) => ({ kind: 'release' as const, record: release })),
  ].flatMap((entry) => {
    const project = projectById.get(entry.record.project_id);
    return project && matches(entry.record.name) ? [{ ...entry, project }] : [];
  });
  return found
    .toSorted(
      (a, b) =>
        collator.compare(a.record.name, b.record.name) ||
        collator.compare(a.project.name, b.project.name),
    )
    .map(({ kind, record, project }): Target =>
      kind === 'cycle'
        ? {
            id: `cycle:${record.id}`,
            label: record.name,
            description: t('palette.kind.cycle', { project: project.name }),
            to: {
              name: 'project',
              params: { projectKey: project.key },
              query: { cycle: record.id },
            },
            glyph: { kind: 'icon', name: 'cycle' },
          }
        : {
            id: `release:${record.id}`,
            label: record.name,
            description: t('palette.kind.release', { project: project.name }),
            to: {
              name: 'releases',
              params: { projectKey: project.key },
              query: { release: record.id },
            },
            glyph: { kind: 'icon', name: 'release' },
          },
    );
});

/** Route names and labels of a project's own pages, as its More menu lists them. */
const PROJECT_PAGES: [string, string][] = [
  ['project-updates', 'project.updates'],
  ['documents', 'project.documents'],
  ['cycles', 'project.cycles'],
  ['releases', 'project.releases'],
  ['insights', 'project.insights'],
  ['settings', 'views.settings'],
];

/** The pages of the project on screen, found by typing, as its More menu would open them. */
const projectPageTargets = computed<Target[]>(() => {
  const key = route.params.projectKey;
  const project =
    typeof key === 'string' && needle.value
      ? projects.value.find((p) => p.key === key && !p.archived_at)
      : undefined;
  if (!project) return [];
  return PROJECT_PAGES.map(([name, label]) => ({
    id: `project-page:${name}`,
    label: t(label),
    description: t('palette.kind.projectPage', { project: project.name }),
    to: { name, params: { projectKey: project.key } },
  })).filter((page) => matches(page.label));
});

const { supported: tracksTime } = useTimer();
const pageTargets = computed<Target[]>(() => {
  const pages: Target[] = [
    { id: 'page:home', label: t('home.heading'), to: { name: 'home' } },
    { id: 'page:inbox', label: t('inbox.heading'), to: { name: 'inbox' } },
    { id: 'page:projects', label: t('projects.heading'), to: { name: 'projects' } },
    { id: 'page:teams', label: t('teams.heading'), to: { name: 'teams' } },
    { id: 'page:team', label: t('team.heading'), to: { name: 'team' } },
    { id: 'page:search', label: t('search.heading'), to: { name: 'search' } },
    ...(tracksTime.value
      ? [{ id: 'page:timesheet', label: t('timesheet.heading'), to: { name: 'timesheet' } }]
      : []),
  ]
    .filter((page) => matches(page.label))
    .map((page) => ({ ...page, description: t('palette.kind.page') }));
  // Setup and settings pages are found by typing; they would crowd the list shown on opening.
  const settings: Target[] = needle.value
    ? SETTINGS_PAGES.map(([name, label]) => ({ id: `page:${name}`, label: t(label), to: { name } }))
        .filter((page) => matches(page.label))
        .map((page) => ({
          ...page,
          description: t('palette.kind.setting'),
          glyph: { kind: 'icon', name: 'settings' } as const,
        }))
    : [];
  return [...projectPageTargets.value, ...pages, ...settings];
});

const itemTargets = computed<Target[]>(() => {
  const locale = i18n.locale.value;
  const collator = new Intl.Collator(formattingLocale(locale));
  const projectById = new Map(
    projects.value
      .filter((project) => !project.archived_at)
      .map((project) => [project.id, project]),
  );
  return (
    items.value
      .flatMap((item) => {
        const project = projectById.get(item.project_id);
        if (!project) return [];
        const ref = item.number != null ? `${project.key}-${item.number}` : '';
        const exact = ref !== '' && ref.toLocaleLowerCase(locale) === needle.value;
        if (!exact && !matches(item.title)) return [];
        return [{ item, project, exact }];
      })
      // An exact ID match comes first; the rest by project, then in each project's own order.
      .toSorted(
        (a, b) =>
          Number(b.exact) - Number(a.exact) ||
          collator.compare(a.project.name, b.project.name) ||
          compareRank(a.item, b.item),
      )
      .slice(0, MAX_ITEMS)
      .map(({ item, project }) => itemTarget(`item:${item.id}`, item, project))
  );
});

const recentTargets = computed<Target[]>(() =>
  recent.value.map((visit) =>
    visit.kind === 'item'
      ? itemTarget(`recent:${visit.key}`, visit.item, visit.project)
      : {
          id: `recent:${visit.key}`,
          label: visit.project.name,
          description: t(`palette.kind.${visit.kind}`, { key: visit.project.key }),
          to: { name: routeOfView(visit.kind), params: { projectKey: visit.project.key } },
          glyph: { kind: 'icon', name: VIEW_ICONS[visit.kind] },
        },
  ),
);

const VIEW_ICONS = { list: 'layout-list', board: 'layout-board', backlog: 'layout-list' } as const;

/** The values of the chosen command that match the text. */
const valueTargets = computed<Target[]>(() => {
  const command = step.value;
  if (!command?.values) return [];
  return command
    .values()
    .filter((value) => matches(value.label) || (value.description && matches(value.description)))
    .map((value) => ({
      id: `value:${value.id}`,
      label: value.label,
      description: value.description,
      group: value.group,
      run: () => command.run(value.id),
    }));
});

/** What matches the text, grouped in the order the palette lists them. */
const found = computed<Target[]>(() => {
  switch (scope.value) {
    case 'values':
      return valueTargets.value;
    case 'commands':
      return commandTargets.value;
    case 'actors':
      return actorTargets.value;
    case 'labels':
      return labelTargets.value;
    case 'projects':
      return projectTargets.value;
    default:
      if (!needle.value) {
        // With items selected, what can be done to them comes first.
        const onSelection = commandTargets.value.filter((target) => target.command?.onSelection);
        const others = commandTargets.value.filter((target) => !target.command?.onSelection);
        return [
          ...grouped(onSelection, t('palette.group.selection', { count: selectionCount.value })),
          ...grouped(recentTargets.value, t('palette.group.recent')),
          ...grouped(others, t('palette.group.commands')),
          ...grouped(pageTargets.value, t('palette.group.pages')),
          ...grouped(projectTargets.value, t('palette.group.projects')),
        ];
      }
      return [
        ...grouped(itemTargets.value, t('palette.group.items')),
        ...grouped(projectTargets.value, t('palette.group.projects')),
        ...grouped(planTargets.value, t('palette.group.plans')),
        ...grouped(actorTargets.value, t('palette.group.actors')),
        ...grouped(pageTargets.value, t('palette.group.pages')),
        ...grouped(commandTargets.value, t('palette.group.commands')),
      ];
  }
});

const targets = computed<Target[]>(() => {
  if (scope.value !== 'all' || !needle.value) return found.value;
  const searchAll: Target = {
    id: 'search',
    label: t('palette.searchAll', { query: text.value }),
    to: { name: 'search', query: { q: text.value } },
    glyph: { kind: 'icon', name: 'search' },
  };
  if (found.value.length > 0) return [...found.value, searchAll];
  // Nothing matches: offer to make it, or to look in descriptions and comments too.
  const create = findCommand('newItem');
  const actions: Target[] = [
    ...(create
      ? [
          {
            id: 'create',
            label: t('palette.createItem', { title: text.value }),
            run: () => create.run(text.value),
            glyph: { kind: 'icon', name: 'plus' } as const,
          },
        ]
      : []),
    searchAll,
  ];
  return grouped(actions, t('palette.noMatch', { query: text.value }));
});

const status = computed(() =>
  query.value.trim() ? t('palette.count', { count: found.value.length }) : undefined,
);

const glyphOf = (option: ComboboxOption) => (option as Target).glyph;

/** Whether the window has room for the panel beside a list (see `usePeek`). */
const peekRoom = useMediaQuery('(width >= 64rem)');

async function go(id: string, modifiers?: ComboboxModifiers) {
  const target = targets.value.find((candidate) => candidate.id === id);
  if (!target) return;
  if (target.command) {
    // A command that needs a value stays open and lists them.
    step.value = target.command;
    query.value = '';
    return;
  }
  // Ctrl+Enter (⌘+Enter) opens a place in a new tab and leaves this one as it is.
  const newTab = isApple ? modifiers?.metaKey : modifiers?.ctrlKey;
  if (newTab && target.to) {
    window.open(router.resolve(target.to).href, '_blank', 'noopener');
    open.value = false;
    return;
  }
  open.value = false;
  // Let the palette hand focus back before a command opens a dialog of its own.
  await nextTick();
  if (target.run) target.run();
  // Shift+Enter shows an item beside its list, where there is room for that.
  else if (modifiers?.shiftKey && target.peek && peekRoom.value) await router.push(target.peek);
  else if (target.to) await router.push(target.to);
}

function onKeydown(event: KeyboardEvent) {
  if (event.key.toLowerCase() !== 'k' || event.altKey || event.shiftKey) return;
  if (!(isApple ? event.metaKey : event.ctrlKey)) return;
  event.preventDefault();
  open.value = true;
}

// Start fresh each time it opens. The dialog is only rendered while open.
watch(open, (value) => {
  if (!value) return;
  query.value = '';
  step.value = undefined;
  selectionDropped.value = false;
});

/** The chips before the field: what the palette acts on, then the chosen command. */
const chips = computed(() => {
  const result: { id: 'selection' | 'step'; label: string }[] = [];
  if (selectionCount.value > 0 && (!step.value || step.value.onSelection))
    result.push({
      id: 'selection',
      label: t('palette.scope.selection', { count: selectionCount.value }),
    });
  if (step.value) result.push({ id: 'step', label: t(step.value.label) });
  return result;
});

const fieldLabel = computed(() =>
  step.value ? t(step.value.valueLabel ?? step.value.label) : t('palette.field'),
);

const field = ref<{ $el: HTMLElement }>();
function removeChip(id: 'selection' | 'step') {
  if (id === 'step') step.value = undefined;
  else {
    selectionDropped.value = true;
    // The chosen command acted on the selection, so it goes too.
    step.value = undefined;
  }
  field.value?.$el.querySelector('input')?.focus();
}

/** Backspace in an empty field takes off the last chip: one step back. */
function onFieldKeydown(event: KeyboardEvent) {
  if (event.key !== 'Backspace' || query.value !== '') return;
  const last = chips.value.at(-1);
  if (!last) return;
  event.preventDefault();
  removeChip(last.id);
}

onMounted(() => document.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown));
</script>

<template>
  <button
    type="button"
    class="palette-button"
    aria-haspopup="dialog"
    :aria-keyshortcuts="isApple ? 'Meta+K' : 'Control+K'"
    @click="open = true"
  >
    <MbIcon name="search" />
    <span>{{ t('palette.open') }}</span>
    <kbd translate="no" aria-hidden="true">{{ shortcut }}</kbd>
  </button>
  <MbDialog
    v-if="open"
    v-model:open="open"
    :title="t('palette.title')"
    :close-label="t('palette.close')"
  >
    <ul v-if="chips.length > 0" class="chips" :aria-label="t('palette.chips')">
      <li v-for="chip in chips" :key="chip.id" class="chip">
        <span>{{ chip.label }}</span>
        <button
          type="button"
          class="chip-remove"
          :aria-label="t('palette.removeChip', { name: chip.label })"
          @click="removeChip(chip.id)"
        >
          <MbIcon name="close" />
        </button>
      </li>
    </ul>
    <MbCombobox
      ref="field"
      v-model="query"
      :label="fieldLabel"
      :options="targets"
      :status="status"
      :empty-text="t('palette.empty')"
      inline
      autofocus
      autocapitalize="off"
      enterkeyhint="go"
      @select="go"
      @keydown="onFieldKeydown"
    >
      <template #leading="{ option }">
        <StatusGlyph
          v-if="glyphOf(option)?.kind === 'status'"
          :category="(glyphOf(option) as { category: string }).category"
        />
        <ActorAvatar
          v-else-if="glyphOf(option)?.kind === 'actor'"
          :actor="(glyphOf(option) as { actor: Actor }).actor"
          size="xs"
        />
        <MbIcon
          v-else-if="glyphOf(option)?.kind === 'icon'"
          :name="(glyphOf(option) as { name: IconName }).name"
        />
      </template>
    </MbCombobox>
    <ul v-if="!query.trim() && !step" class="prefixes" :aria-label="t('palette.prefixes')">
      <li><kbd translate="no">&gt;</kbd> {{ t('palette.prefix.commands') }}</li>
      <li><kbd translate="no">#</kbd> {{ t('palette.prefix.labels') }}</li>
      <li><kbd translate="no">@</kbd> {{ t('palette.prefix.actors') }}</li>
      <li><kbd translate="no">:</kbd> {{ t('palette.prefix.projects') }}</li>
    </ul>
    <ul class="hints" :aria-label="t('palette.hints')">
      <li>{{ t('palette.hint.move') }}</li>
      <li>{{ t('palette.hint.open') }}</li>
      <li>{{ t('palette.hint.newTab', { key: isApple ? '⌘' : 'Ctrl' }) }}</li>
      <li v-if="peekRoom">{{ t('palette.hint.peek') }}</li>
      <li>{{ t('palette.hint.close') }}</li>
    </ul>
  </MbDialog>
</template>

<style scoped>
.palette-button {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
  box-sizing: border-box;
  min-block-size: var(--mb-control-md);
  padding-inline: var(--mb-space-4) var(--mb-space-2);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-raised);
  box-shadow: var(--mb-shadow-raised);
  color: var(--mb-color-text-muted);
  font: inherit;
  font-size: var(--mb-font-size-sm);
  cursor: pointer;
}

@media (hover: hover) {
  .palette-button:hover {
    border-color: var(--mb-color-border);
    color: var(--mb-color-text);
  }
}

.palette-button kbd {
  margin-inline-start: auto;
}

kbd {
  padding-block: 0.125rem;
  padding-inline: var(--mb-space-2);
  border-radius: var(--mb-radius-sm);
  background-color: var(--mb-color-surface);
  color: var(--mb-color-text-muted);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-1);
  margin: 0 0 var(--mb-space-2);
  padding: 0;
  list-style: none;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
  padding-inline: var(--mb-space-2) 0;
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-surface);
  font-size: var(--mb-font-size-sm);
}

.chip-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-inline-size: 1.5rem;
  min-block-size: 1.5rem;
  padding: 0;
  border: 0;
  border-radius: var(--mb-radius-pill);
  background: none;
  color: var(--mb-color-text-muted);
  cursor: pointer;
}

@media (hover: hover) {
  .chip-remove:hover {
    color: var(--mb-color-text);
  }
}

.prefixes,
.hints {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-1) var(--mb-space-4);
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
}

.prefixes {
  margin-block-start: var(--mb-space-2);
}

.hints {
  margin-block-start: var(--mb-space-3);
  padding-block-start: var(--mb-space-2);
  border-block-start: 1px solid var(--mb-color-hairline);
}

@media (forced-colors: active) {
  .palette-button {
    border-color: ButtonText;
  }
}
</style>
