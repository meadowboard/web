<script setup lang="ts">
import { MbCombobox, MbDialog, MbIcon, type ComboboxOption } from '@meadowboard/ui';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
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

interface Target extends ComboboxOption {
  to: RouteLocationRaw;
}

function itemLabel(item: Item, project: Project): string {
  return item.number != null
    ? t('palette.itemLabel', { ref: `${project.key}-${item.number}`, title: item.title })
    : item.title;
}

const needle = computed(() => query.value.trim().toLocaleLowerCase(i18n.locale.value));

function matches(text: string): boolean {
  return text.toLocaleLowerCase(i18n.locale.value).includes(needle.value);
}

const targets = computed<Target[]>(() => {
  const locale = i18n.locale.value;
  const collator = new Intl.Collator(formattingLocale(locale));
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
        .map((page) => ({ ...page, description: t('palette.kind.setting') }))
    : [];

  const visibleProjects = projects.value
    .filter((project) => !project.archived_at)
    .toSorted((a, b) => collator.compare(a.name, b.name));
  const projectTargets: Target[] = visibleProjects
    .filter((project) => matches(project.name) || matches(project.key))
    .map((project) => ({
      id: `project:${project.id}`,
      label: project.name,
      description: t('palette.kind.project', { key: project.key }),
      to: { name: 'project', params: { projectKey: project.key } },
    }));

  const statusById = new Map(statuses.value.map((status) => [status.id, status]));
  const itemDescription = (item: Item, project: Project) =>
    t('palette.kind.item', {
      project: project.name,
      status: statusName(i18n, statusById.get(item.status_id)),
    });

  if (!needle.value) {
    const recentTargets: Target[] = recent.value.map((visit) =>
      visit.kind === 'item'
        ? {
            id: `recent:${visit.key}`,
            label: itemLabel(visit.item, visit.project),
            description: itemDescription(visit.item, visit.project),
            to: {
              name: 'item',
              params: { projectKey: visit.project.key, itemId: visit.item.id },
            },
          }
        : {
            id: `recent:${visit.key}`,
            label: visit.project.name,
            description: t(`palette.kind.${visit.kind}`, { key: visit.project.key }),
            to: {
              name: routeOfView(visit.kind),
              params: { projectKey: visit.project.key },
            },
          },
    );
    const group = (targets: Target[], label: string) =>
      recentTargets.length > 0 ? targets.map((target) => ({ ...target, group: label })) : targets;
    return [
      ...group(recentTargets, t('palette.group.recent')),
      ...group(pages, t('palette.group.pages')),
      ...group(projectTargets, t('palette.group.projects')),
    ];
  }

  const projectById = new Map(visibleProjects.map((project) => [project.id, project]));
  const itemTargets = items.value
    .flatMap((item) => {
      const project = projectById.get(item.project_id);
      if (!project) return [];
      const ref = item.number != null ? `${project.key}-${item.number}` : '';
      const exact = ref !== '' && ref.toLocaleLowerCase(locale) === needle.value;
      if (!exact && !matches(item.title)) return [];
      return [{ item, project, ref, exact }];
    })
    // An exact ID match comes first; the rest by project, then in each project's own order.
    .toSorted(
      (a, b) =>
        Number(b.exact) - Number(a.exact) ||
        collator.compare(a.project.name, b.project.name) ||
        compareRank(a.item, b.item),
    )
    .slice(0, MAX_ITEMS)
    .map(({ item, project }) => ({
      id: `item:${item.id}`,
      label: itemLabel(item, project),
      description: itemDescription(item, project),
      to: { name: 'item', params: { projectKey: project.key, itemId: item.id } },
    }));

  const searchAll: Target = {
    id: 'search',
    label: t('palette.searchAll', { query: query.value.trim() }),
    to: { name: 'search', query: { q: query.value.trim() } },
  };
  const actorTargets: Target[] = actors.value
    .filter((actor) => matches(actor.display_name))
    .toSorted((a, b) => collator.compare(a.display_name, b.display_name))
    .map((actor) => ({
      id: `actor:${actor.id}`,
      label: actor.display_name,
      description: t(`team.kind.${actor.kind}`),
      to: { name: 'actor', params: { actorId: actor.id } },
    }));

  return [...itemTargets, ...projectTargets, ...actorTargets, ...pages, ...settings, searchAll];
});

const status = computed(() =>
  needle.value ? t('palette.count', { count: targets.value.length }) : undefined,
);

async function go(id: string) {
  const target = targets.value.find((candidate) => candidate.id === id);
  if (!target) return;
  open.value = false;
  await router.push(target.to);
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
    />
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

@media (forced-colors: active) {
  .palette-button {
    border-color: ButtonText;
  }
}
</style>
