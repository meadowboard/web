<script setup lang="ts">
import { MbCombobox, MbDialog, MbIcon, type ComboboxOption, type IconName } from '@meadowboard/ui';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter, type RouteLocationRaw } from 'vue-router';
import { useI18n } from './i18n/index.ts';
import { formattingLocale } from './i18n/locales.ts';
import {
  compareRank,
  useRecords,
  type Actor,
  type Item,
  type Project,
  type Status,
} from './workspace/index.ts';
import { routeOfView, useRecent } from './recent.ts';
import { availableCommands, findCommand } from './commands.ts';
import { singleKeyShortcuts } from './shortcuts/state.ts';
import ActorAvatar from './views/ActorAvatar.vue';
import StatusGlyph from './views/StatusGlyph.vue';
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
  ['preferences', 'preferences.heading'],
];

/** At most this many items are listed, so the list stays short enough to scan. */
const MAX_ITEMS = 20;

const i18n = useI18n();
const { t } = i18n;
const router = useRouter();

const projects = useRecords<Project>('project');
const items = useRecords<Item>('item');
const statuses = useRecords<Status>('status');
const actors = useRecords<Actor>('actor');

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
  run?: () => void;
  glyph?: Glyph;
}

/**
 * A query may start with a prefix that narrows it to one kind: `>` commands, `@` people and
 * agents, `:` projects. Prefixes are punctuation, the same in every language.
 */
const PREFIXES = { '>': 'commands', '@': 'actors', ':': 'projects' } as const;
type Scope = (typeof PREFIXES)[keyof typeof PREFIXES] | 'all';

const scope = computed<Scope>(
  () => PREFIXES[query.value.trimStart().charAt(0) as keyof typeof PREFIXES] ?? 'all',
);
/** What was typed, without the prefix. */
const text = computed(() => {
  const trimmed = query.value.trim();
  return scope.value === 'all' ? trimmed : trimmed.slice(1).trim();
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
    glyph: { kind: 'status', category: status?.category ?? 'todo' },
  };
}

const grouped = (targets: Target[], group: string) =>
  targets.map((target) => ({ ...target, group }));

const commandTargets = computed<Target[]>(() =>
  availableCommands()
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
        run: () => command.run(),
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
      to: { name: 'project', params: { projectKey: project.key } },
      glyph: { kind: 'icon', name: 'project' },
    }));
});

const actorTargets = computed<Target[]>(() => {
  const collator = new Intl.Collator(formattingLocale(i18n.locale.value));
  return actors.value
    .filter((actor) => matches(actor.display_name))
    .toSorted((a, b) => collator.compare(a.display_name, b.display_name))
    .map((actor) => ({
      id: `actor:${actor.id}`,
      label: actor.display_name,
      description: t(`team.kind.${actor.kind}`),
      to: { name: 'actor', params: { actorId: actor.id } },
      glyph: { kind: 'actor', actor },
    }));
});

const pageTargets = computed<Target[]>(() => {
  const pages: Target[] = [
    { id: 'page:home', label: t('home.heading'), to: { name: 'home' } },
    { id: 'page:inbox', label: t('inbox.heading'), to: { name: 'inbox' } },
    { id: 'page:projects', label: t('projects.heading'), to: { name: 'projects' } },
    { id: 'page:teams', label: t('teams.heading'), to: { name: 'teams' } },
    { id: 'page:team', label: t('team.heading'), to: { name: 'team' } },
    { id: 'page:search', label: t('search.heading'), to: { name: 'search' } },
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
  return [...pages, ...settings];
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

/** What matches the text, grouped in the order the palette lists them. */
const found = computed<Target[]>(() => {
  switch (scope.value) {
    case 'commands':
      return commandTargets.value;
    case 'actors':
      return actorTargets.value;
    case 'projects':
      return projectTargets.value;
    default:
      if (!needle.value)
        return [
          ...grouped(recentTargets.value, t('palette.group.recent')),
          ...grouped(commandTargets.value, t('palette.group.commands')),
          ...grouped(pageTargets.value, t('palette.group.pages')),
          ...grouped(projectTargets.value, t('palette.group.projects')),
        ];
      return [
        ...grouped(itemTargets.value, t('palette.group.items')),
        ...grouped(projectTargets.value, t('palette.group.projects')),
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

async function go(id: string) {
  const target = targets.value.find((candidate) => candidate.id === id);
  if (!target) return;
  open.value = false;
  // Let the palette hand focus back before a command opens a dialog of its own.
  await nextTick();
  if (target.run) target.run();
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
  if (value) query.value = '';
});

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
    <MbCombobox
      v-model="query"
      :label="t('palette.field')"
      :options="targets"
      :status="status"
      :empty-text="t('palette.empty')"
      inline
      autofocus
      autocapitalize="off"
      enterkeyhint="go"
      @select="go"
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
    <ul v-if="!query.trim()" class="prefixes" :aria-label="t('palette.prefixes')">
      <li><kbd translate="no">&gt;</kbd> {{ t('palette.prefix.commands') }}</li>
      <li><kbd translate="no">@</kbd> {{ t('palette.prefix.actors') }}</li>
      <li><kbd translate="no">:</kbd> {{ t('palette.prefix.projects') }}</li>
    </ul>
    <ul class="hints" :aria-label="t('palette.hints')">
      <li>{{ t('palette.hint.move') }}</li>
      <li>{{ t('palette.hint.open') }}</li>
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

.palette-button:hover {
  border-color: var(--mb-color-border);
  color: var(--mb-color-text);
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
