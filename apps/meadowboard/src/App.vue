<script setup lang="ts">
import { projectHome } from './views/project-home.ts';
import {
  announce,
  MbButton,
  MbIcon,
  MbIconButton,
  MbLiveRegion,
  MbMenuButton,
  MbToastRegion,
  type MenuItem,
} from '@meadowboard/ui';
import { computed, nextTick, onMounted, onUnmounted, ref, useId, watch } from 'vue';
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router';
import { useEdgeSwipe } from './edge-swipe.ts';
import { showCountOnAppIcon } from './app-badge.ts';
import { useOpenChanges } from './changes/open-changes.ts';
import { useAccount } from './connection/account.ts';
import { loadMessages, useI18n } from './i18n/index.ts';
import { preferredLocale, syncPreferences, usePreferences } from './preferences.ts';
import RunningTimer from './timer/RunningTimer.vue';
import { useTimer, useTimerSync } from './timer/timer.ts';
import { trackRecent } from './recent.ts';
import { useFavorites } from './views/favorites.ts';
import { useInbox } from './views/inbox.ts';
import { LAYOUT_ICONS, viewLocation } from './views/saved-views.ts';
import { isTyping, onRedoKey, onUndoKey } from './undo.ts';
import CommandPalette from './CommandPalette.vue';
import { useCommand } from './commands.ts';
import KeyboardShortcuts from './shortcuts/KeyboardShortcuts.vue';
import { singleKeyShortcuts } from './shortcuts/state.ts';
import { sidebarHidden, toggleSidebar } from './sidebar.ts';
import { useMediaQuery } from './views/peek.ts';
import NewItemButton from './views/NewItemButton.vue';
import SyncState from './SyncState.vue';
import ErrorBoundary from './ErrorBoundary.vue';
import { watchOutcomes } from './outcomes.ts';
import { watchRejectedItems } from './sync/rejected-items.ts';
import UpdatePrompt from './UpdatePrompt.vue';
import { useWorkspaceName } from './workspace-name.ts';
import {
  useEngine,
  useRecords,
  type Cycle,
  type Project,
  type Release,
  type SavedView,
  type Team,
} from './workspace/index.ts';

const i18n = useI18n();
const { t, locale } = i18n;

// Preferences follow the person across devices: changes from the server apply here, and
// changes made here are sent.
const preferences = usePreferences();
onUnmounted(syncPreferences(preferences, useEngine()));
// A change the server refused, or that became a proposal, says so instead of quietly reverting.
onUnmounted(watchOutcomes(useEngine(), i18n));
onUnmounted(watchRejectedItems(useEngine()));
// Ctrl+Z (⌘Z) undoes the newest change made on this device, anywhere outside a field, and
// Ctrl+Shift+Z (⌘⇧Z) makes it again.
const undoKey = (event: KeyboardEvent) => {
  void onUndoKey(event, t);
  void onRedoKey(event, t);
};

// New item: in the sidebar (or the phone bar), and on `C` anywhere outside a field or dialog.
const newItem = ref<{ start: () => void; startWith: (title: string) => void }>();
useCommand({
  id: 'newItem',
  label: 'newItem.button',
  icon: 'plus',
  keys: { shown: 'C', aria: 'C', single: true },
  run: (text) => newItem.value?.startWith(text ?? ''),
});
function onNewItemKey(event: KeyboardEvent) {
  if (
    event.key.toLowerCase() !== 'c' ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey
  )
    return;
  if (event.defaultPrevented || event.repeat || isTyping(event.target)) return;
  if (!singleKeyShortcuts.value) return;
  // Not while a dialog, menu or sheet is open (they are only rendered while open).
  if (document.querySelector('dialog[open], [role="menu"], [popover]')) return;
  event.preventDefault();
  newItem.value?.start();
}
onMounted(() => document.addEventListener('keydown', onNewItemKey));

// `[` hides the sidebar on wide screens, leaving a slim bar with the button that shows it again.
// Narrower screens already have a top bar (and phones a drawer), so it does nothing there.
const wide = useMediaQuery('(width >= 60rem)');
const collapsed = computed(() => wide.value && sidebarHidden.value);
function onSidebarToggle() {
  // Focus inside the navigation would be lost when it hides, so it moves to the button.
  const nav = document.getElementById(`${navId}-nav`);
  const hidden = toggleSidebar();
  if (hidden && nav?.contains(document.activeElement)) {
    document.getElementById(`${navId}-sidebar`)?.focus();
  }
  announce(t(hidden ? 'nav.sidebarHidden' : 'nav.sidebarShown'));
}
useCommand({
  id: 'toggleSidebar',
  label: 'nav.toggleSidebar',
  icon: 'sidebar',
  keys: { shown: '[', aria: '[', single: true },
  available: () => wide.value,
  run: onSidebarToggle,
});
function onSidebarKey(event: KeyboardEvent) {
  if (event.key !== '[' || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.defaultPrevented || event.repeat || isTyping(event.target)) return;
  if (!singleKeyShortcuts.value || !wide.value) return;
  if (document.querySelector('dialog[open], [role="menu"], [popover]')) return;
  event.preventDefault();
  onSidebarToggle();
}
onMounted(() => document.addEventListener('keydown', onSidebarKey));
onUnmounted(() => document.removeEventListener('keydown', onSidebarKey));

// F6 and Shift+F6 move focus between the page's regions: the sidebar (or the phone's top bar),
// the main content, the phone's bottom bar and, when any are showing, the notifications.
const header = ref<HTMLElement>();
const bottomBar = ref<HTMLElement>();
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled])';
function regionTarget(region: HTMLElement): HTMLElement | null {
  if (region === main.value) return region;
  return (
    region.querySelector<HTMLElement>('[aria-current="page"]') ??
    region.querySelector<HTMLElement>(FOCUSABLE)
  );
}
function onRegionKey(event: KeyboardEvent) {
  if (event.key !== 'F6' || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.defaultPrevented || document.querySelector('dialog[open]')) return;
  const toasts = document.querySelector<HTMLElement>('.mb-toast-region');
  const regions = [header.value, main.value, bottomBar.value, toasts].filter(
    (region): region is HTMLElement => !!region && regionTarget(region) !== null,
  );
  if (regions.length === 0) return;
  event.preventDefault();
  const current = regions.findIndex((region) => region.contains(document.activeElement));
  const step = event.shiftKey ? -1 : 1;
  const next =
    current === -1
      ? event.shiftKey
        ? regions.length - 1
        : 0
      : (current + step + regions.length) % regions.length;
  regionTarget(regions[next]!)?.focus();
}
onMounted(() => document.addEventListener('keydown', onRegionKey));
onUnmounted(() => document.removeEventListener('keydown', onRegionKey));
onUnmounted(() => document.removeEventListener('keydown', onNewItemKey));
/** Pages with their own main action get a secondary New item, keeping one lime action. */
const PAGES_WITH_MAIN_ACTION = new Set([
  'projects',
  'teams',
  'initiatives',
  'cycles',
  'releases',
  'project-updates',
  'documents',
  'document',
  'inbox',
  'item',
  'settings',
  'general',
  'members',
  'automations',
  'fields',
  'agents',
  'apps',
  'models',
  'signInProviders',
  'export',
  'change-set',
  'setup',
  'playbook',
  'setup-assistant',
]);
const newItemVariant = computed(() =>
  PAGES_WITH_MAIN_ACTION.has(String(route.name)) ? 'secondary' : 'highlight',
);
onMounted(() => document.addEventListener('keydown', undoKey));
onUnmounted(() => document.removeEventListener('keydown', undoKey));

// A new language choice, made here or on another device, switches the whole interface.
watch(
  () => preferences.language,
  async () => {
    const next = preferredLocale(preferences, navigator.languages);
    if (next === locale.value) return;
    const messages = await loadMessages(next);
    i18n.setLocale(next, messages);
    document.documentElement.lang = next;
  },
);
const main = ref<HTMLElement>();
const navId = useId();

const route = useRoute();
// Members live on the server only, so the page is offered only when signed in to one.
const account = useAccount();
trackRecent(route);
useTimerSync();
// Servers with timers have timesheets too; the link stays away from the others, and from guests.
const { supported: tracksTime } = useTimer();
const { unread } = useInbox();
// An installed app shows the unread Inbox count on its icon, where the system supports it.
showCountOnAppIcon(unread);
const openChanges = useOpenChanges(() => Boolean(account));
// The workspace's name lives on the server, so only a signed-in client shows it.
const workspaceName = account ? useWorkspaceName().label : undefined;
// The sidebar marks the section and project the current page belongs to, even on nested pages
// such as an item or the board.
const currentProject = computed(() => route.params.projectKey);
const inProjects = computed(() => route.path.startsWith('/projects'));
const inTeams = computed(() => route.path.startsWith('/teams'));
const inInitiatives = computed(() => route.path.startsWith('/initiatives'));
const inChanges = computed(() => route.path.startsWith('/changes'));
const inPeople = computed(() => /^\/team(\/|$)/.test(route.path));
const WORKSPACE_PAGES = new Set([
  'fields',
  'setup',
  'playbook',
  'automations',
  'general',
  'members',
  'agents',
  'apps',
  'models',
  'signInProviders',
  'export',
  'erasure',
]);
const inWorkspace = computed(() => WORKSPACE_PAGES.has(String(route.name)));

// Active projects, for quick switching from the sidebar.
const allProjects = useRecords<Project>('project');
/** The open project on screen, if any: New item in the phone bar adds to it without asking. */
const projectOnScreen = computed(() =>
  allProjects.value.find((p) => p.key === route.params.projectKey && !p.archived_at),
);
const projects = computed(() => {
  const collator = new Intl.Collator(locale.value);
  return allProjects.value
    .filter((project) => !project.archived_at)
    .toSorted((a, b) => collator.compare(a.name, b.name));
});

// Favourites in the person's own order: projects, teams, saved views, cycles and releases they
// can see.
const { list: favoriteList, setFavorite, swap } = useFavorites();
const savedViews = useRecords<SavedView>('view');
const allCycles = useRecords<Cycle>('cycle');
const allReleases = useRecords<Release>('release');
/** Move up, Move down and Remove, in each favourite's menu: reordering without dragging. */
const favoriteName = (entry: FavoriteEntry) =>
  entry.kind === 'project'
    ? entry.project.name
    : entry.kind === 'team'
      ? entry.team.name
      : entry.kind === 'view'
        ? entry.view.name
        : entry.kind === 'cycle'
          ? entry.cycle.name
          : entry.release.name;
function favoriteMenu(index: number): MenuItem[] {
  return [
    { id: 'up', label: t('favorites.moveUp'), icon: 'arrow-up', disabled: index === 0 },
    {
      id: 'down',
      label: t('favorites.moveDown'),
      icon: 'arrow-down',
      disabled: index === favorites.value.length - 1,
    },
    { id: 'remove', label: t('favorites.remove'), icon: 'close' },
  ];
}
async function onFavoriteMenu(index: number, action: string) {
  const entry = favorites.value[index];
  if (!entry) return;
  const name = favoriteName(entry);
  if (action === 'remove') {
    await setFavorite(entry.kind, entry.id, false, name);
    return;
  }
  const other = favorites.value[action === 'up' ? index - 1 : index + 1];
  if (!other) return;
  await swap(entry, other);
  announce(t(action === 'up' ? 'favorites.movedUp' : 'favorites.movedDown', { name }));
  // Moving the row in the page drops focus; keep it on the moved favourite's menu button.
  await nextTick();
  document
    .querySelector<HTMLElement>(`[data-favorite="${entry.kind}:${entry.id}"] .favorite-menu button`)
    ?.focus();
}

type FavoriteEntry =
  | { kind: 'project'; id: string; project: Project }
  | { kind: 'team'; id: string; team: Team }
  | { kind: 'view'; id: string; view: SavedView; project: Project }
  | { kind: 'cycle'; id: string; cycle: Cycle; project: Project }
  | { kind: 'release'; id: string; release: Release; project: Project };
const favorites = computed(() =>
  favoriteList.value.flatMap((favorite): FavoriteEntry[] => {
    if (favorite.kind === 'project') {
      const project = projects.value.find((p) => p.id === favorite.id);
      return project ? [{ kind: 'project', id: project.id, project }] : [];
    }
    if (favorite.kind === 'team') {
      const team = allTeams.value.find((x) => x.id === favorite.id);
      return team ? [{ kind: 'team', id: team.id, team }] : [];
    }
    if (favorite.kind === 'view') {
      const view = savedViews.value.find((v) => v.id === favorite.id);
      const project =
        view?.scope.kind === 'project'
          ? projects.value.find((p) => p.id === view.scope.id)
          : undefined;
      return view && project ? [{ kind: 'view', id: view.id, view, project }] : [];
    }
    if (favorite.kind === 'cycle') {
      const cycle = allCycles.value.find((c) => c.id === favorite.id);
      const project = cycle && projects.value.find((p) => p.id === cycle.project_id);
      return cycle && project ? [{ kind: 'cycle', id: cycle.id, cycle, project }] : [];
    }
    if (favorite.kind === 'release') {
      const release = allReleases.value.find((r) => r.id === favorite.id);
      const project = release && projects.value.find((p) => p.id === release.project_id);
      return release && project ? [{ kind: 'release', id: release.id, release, project }] : [];
    }
    return [];
  }),
);

// Projects grouped by team, teams by name; projects without a team come last.
const allTeams = useRecords<Team>('team');
const teams = computed(() => {
  const collator = new Intl.Collator(locale.value);
  return allTeams.value
    .map((team) => ({ team, projects: projects.value.filter((p) => p.team_id === team.id) }))
    .filter((group) => group.projects.length > 0)
    .toSorted((a, b) => collator.compare(a.team.name, b.team.name));
});
const unteamed = computed(() =>
  projects.value.filter((p) => !p.team_id || !allTeams.value.some((team) => team.id === p.team_id)),
);

// Teams start open; closing one is remembered for this visit.
const closedTeams = ref(new Set<string>());
function toggleTeam(id: string) {
  const next = new Set(closedTeams.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  closedTeams.value = next;
}

// Phones (below 40rem) get their own shell: a top bar with a menu button, the navigation in a
// drawer (a modal dialog from the inline start) and a bar of the main destinations at the bottom.
const phoneQuery = globalThis.matchMedia?.('(width < 40rem)');
const phone = ref(phoneQuery?.matches ?? false);
const drawer = ref<HTMLDialogElement>();
const drawerButton = ref<{ $el: HTMLElement }>();
function onPhoneChange(event: MediaQueryListEvent) {
  phone.value = event.matches;
  if (!event.matches) drawer.value?.close();
}
onMounted(() => phoneQuery?.addEventListener?.('change', onPhoneChange));
onUnmounted(() => phoneQuery?.removeEventListener?.('change', onPhoneChange));
function openDrawer() {
  if (!drawer.value?.open) drawer.value?.showModal();
}
// A swipe in from the inline-start edge opens the drawer too.
useEdgeSwipe({ enabled: () => phone.value, open: openDrawer });
/** Closes the drawer; focus goes back to the menu button unless a new page takes it. */
function closeDrawer(returnFocus = true) {
  if (!drawer.value?.open) return;
  drawer.value.close();
  if (returnFocus) drawerButton.value?.$el.querySelector('button')?.focus();
}
/** A tap on the backdrop (the dialog itself, outside its panel) closes the drawer. */
function onDrawerClick(event: MouseEvent) {
  if (event.target === drawer.value) closeDrawer();
}

// After client-side navigation, move focus to the new page's heading so screen readers
// announce it and keyboard users start from the top of the new content.
const router = useRouter();
/** The address the app was loaded at: arriving there is not a move the person made. */
const loadedAt = router.options.history.location;
router.afterEach(async (to, from, failure) => {
  if (failure) return;
  // Following a link in the drawer closes it; the new page's heading then takes focus. The
  // first navigation (when the app loads) leaves a drawer opened in the meantime alone.
  if (from.matched.length) closeDrawer(false);
  // Loading the app keeps focus at the top of the document. A page chosen while the first one
  // was still loading replaces that navigation, so it too starts with no page behind it, but
  // the person moved to it.
  const arriving =
    !from.matched.length && (to.redirectedFrom?.fullPath ?? to.fullPath) === loadedAt;
  // A query-only change (such as a filter) is not a new page; leave focus where it is.
  if (arriving || to.path === from.path) return;
  await nextTick();
  (main.value?.querySelector<HTMLElement>('h1') ?? main.value)?.focus();
});
</script>

<template>
  <a class="skip-link" href="#main">{{ t('app.skipToMain') }}</a>
  <div class="app-shell" :class="{ 'is-collapsed': collapsed }">
    <header ref="header" class="app-header">
      <!-- Review lives in the drawer, so changes waiting for review show as a dot on its button. -->
      <span v-if="phone" class="drawer-toggle">
        <MbIconButton
          ref="drawerButton"
          class="drawer-button"
          icon="sidebar"
          :label="
            openChanges.waiting.value > 0
              ? t('nav.openMenuWaiting', { count: openChanges.waiting.value })
              : t('nav.openMenu')
          "
          aria-haspopup="dialog"
          @click="openDrawer"
        />
        <span v-if="openChanges.waiting.value > 0" class="drawer-dot" aria-hidden="true"></span>
      </span>
      <div class="shell-top">
        <div class="identity" :class="{ 'is-named': workspaceName }">
          <span class="brand" translate="no">
            <svg aria-hidden="true" focusable="false" viewBox="0 0 32 32" width="26" height="26">
              <path class="blade" d="M4 29V20Q4 14 10 14V29Z" />
              <path class="blade" d="M13 29V10Q13 3 19 3V29Z" />
              <path class="blade blade--light" d="M22 29V15Q22 9 28 9V29Z" />
            </svg>
            <span>meadowboard</span>
          </span>
          <p v-if="workspaceName" class="workspace-name" translate="no" data-workspace-name>
            {{ workspaceName }}
          </p>
        </div>
        <MbIconButton
          v-if="wide"
          :id="`${navId}-sidebar`"
          class="sidebar-toggle"
          icon="sidebar"
          :label="t('nav.sidebar')"
          :keys="[['[']]"
          aria-keyshortcuts="["
          :aria-expanded="!collapsed"
          :aria-controls="`${navId}-nav`"
          @click="onSidebarToggle"
        />
      </div>
      <CommandPalette />
      <NewItemButton v-if="!phone" ref="newItem" :project="projectOnScreen">
        <template #trigger="{ start }">
          <MbButton
            :variant="newItemVariant"
            icon="plus"
            class="sidebar-new"
            aria-keyshortcuts="C"
            @click="start"
          >
            {{ t('newItem.button') }}
            <kbd translate="no" aria-hidden="true">C</kbd>
          </MbButton>
        </template>
      </NewItemButton>
      <RunningTimer v-if="account" />
      <KeyboardShortcuts />
      <!-- On a phone the navigation moves into the drawer. -->
      <Teleport defer :to="`#${navId}-drawer`" :disabled="!phone">
        <nav
          :id="`${navId}-nav`"
          :aria-label="phone ? t('nav.menu') : t('nav.main')"
          class="app-nav"
        >
          <ul class="nav-list">
            <li class="in-bar">
              <RouterLink :to="{ name: 'home' }">
                <MbIcon name="my-work" />
                {{ t('home.heading') }}
              </RouterLink>
            </li>
            <li class="in-bar">
              <RouterLink :to="{ name: 'inbox' }">
                <MbIcon name="inbox" />
                {{ t('inbox.heading') }}
                <template v-if="unread > 0">
                  <span class="nav-count" aria-hidden="true">{{ unread }}</span>
                  <span class="mb-visually-hidden">{{ t('nav.unread', { count: unread }) }}</span>
                </template>
              </RouterLink>
            </li>
            <li>
              <RouterLink :to="{ name: 'projects' }" :class="{ 'is-current': inProjects }">
                <MbIcon name="project" />
                {{ t('projects.heading') }}
              </RouterLink>
            </li>
            <li class="in-bar">
              <RouterLink :to="{ name: 'search' }">
                <MbIcon name="search" />
                {{ t('search.heading') }}
              </RouterLink>
            </li>
          </ul>

          <section
            v-if="favorites.length > 0"
            class="project-section"
            :aria-labelledby="`${navId}-favorites`"
          >
            <h2 :id="`${navId}-favorites`" class="section-label">{{ t('nav.favorites') }}</h2>
            <ul class="nav-list">
              <li
                v-for="(favorite, index) in favorites"
                :key="`${favorite.kind}:${favorite.id}`"
                class="favorite"
                :data-favorite="`${favorite.kind}:${favorite.id}`"
              >
                <RouterLink
                  v-if="favorite.kind === 'project'"
                  :to="projectHome(favorite.project)"
                  class="project-link"
                  :class="{ 'is-current': currentProject === favorite.project.key }"
                >
                  <span v-if="favorite.project.icon" class="entity-icon" aria-hidden="true">{{
                    favorite.project.icon
                  }}</span>
                  <span class="project-key" translate="no">{{ favorite.project.key }}</span>
                  {{ ' ' }}
                  <span class="project-name">{{ favorite.project.name }}</span>
                </RouterLink>
                <RouterLink
                  v-else-if="favorite.kind === 'team'"
                  :to="{ name: 'team-page', params: { teamKey: favorite.team.key } }"
                >
                  <span v-if="favorite.team.icon" class="entity-icon" aria-hidden="true">{{
                    favorite.team.icon
                  }}</span>
                  <MbIcon v-else name="team" />
                  <span class="project-name" translate="no">{{ favorite.team.name }}</span>
                </RouterLink>
                <RouterLink
                  v-else-if="favorite.kind === 'cycle'"
                  :to="{
                    name: 'project',
                    params: { projectKey: favorite.project.key },
                    query: { cycle: favorite.cycle.id },
                  }"
                  :class="{
                    'is-current':
                      currentProject === favorite.project.key &&
                      route.query.cycle === favorite.cycle.id,
                  }"
                >
                  <MbIcon name="cycle" />
                  <span class="project-key" translate="no">{{ favorite.project.key }}</span>
                  {{ ' ' }}
                  <span class="project-name" translate="no">{{ favorite.cycle.name }}</span>
                </RouterLink>
                <RouterLink
                  v-else-if="favorite.kind === 'release'"
                  :to="{
                    name: 'releases',
                    params: { projectKey: favorite.project.key },
                    query: { release: favorite.release.id },
                  }"
                >
                  <MbIcon name="release" />
                  <span class="project-key" translate="no">{{ favorite.project.key }}</span>
                  {{ ' ' }}
                  <span class="project-name" translate="no">{{ favorite.release.name }}</span>
                </RouterLink>
                <RouterLink
                  v-else
                  :to="viewLocation(favorite.view, favorite.project)"
                  :class="{ 'is-current': route.query.view === favorite.view.id }"
                >
                  <MbIcon :name="LAYOUT_ICONS[favorite.view.layout]" />
                  <span class="project-name" translate="no">{{ favorite.view.name }}</span>
                </RouterLink>
                <MbMenuButton
                  class="favorite-menu"
                  variant="quiet"
                  align="end"
                  :items="favoriteMenu(index)"
                  @select="onFavoriteMenu(index, $event)"
                >
                  <MbIcon name="more" />
                  <span class="mb-visually-hidden">{{
                    t('favorites.options', { name: favoriteName(favorite) })
                  }}</span>
                </MbMenuButton>
              </li>
            </ul>
          </section>

          <section
            v-if="teams.length > 0"
            class="project-section"
            :aria-labelledby="`${navId}-teams`"
          >
            <h2 :id="`${navId}-teams`" class="section-label">{{ t('nav.teams') }}</h2>
            <ul class="nav-list">
              <li v-for="{ team, projects: teamProjects } in teams" :key="team.id">
                <button
                  type="button"
                  class="team-toggle"
                  :aria-expanded="!closedTeams.has(team.id)"
                  :aria-controls="`${navId}-team-${team.id}`"
                  @click="toggleTeam(team.id)"
                >
                  <MbIcon name="chevron-end" class="team-chevron" />
                  <span v-if="team.icon" class="entity-icon" aria-hidden="true">{{
                    team.icon
                  }}</span>
                  <span class="project-name">{{ team.name }}</span>
                </button>
                <ul
                  v-show="!closedTeams.has(team.id)"
                  :id="`${navId}-team-${team.id}`"
                  class="nav-list nested"
                >
                  <li v-for="project in teamProjects" :key="project.id">
                    <RouterLink
                      :to="projectHome(project)"
                      class="project-link"
                      :class="{ 'is-current': currentProject === project.key }"
                    >
                      <span v-if="project.icon" class="entity-icon" aria-hidden="true">{{
                        project.icon
                      }}</span>
                      <span class="project-key" translate="no">{{ project.key }}</span>
                      {{ ' ' }}
                      <span class="project-name">{{ project.name }}</span>
                    </RouterLink>
                  </li>
                </ul>
              </li>
            </ul>
          </section>

          <section
            v-if="unteamed.length > 0"
            class="project-section"
            :aria-labelledby="`${navId}-projects`"
          >
            <h2 :id="`${navId}-projects`" class="section-label">
              {{ teams.length > 0 ? t('nav.otherProjects') : t('nav.projects') }}
            </h2>
            <ul class="nav-list">
              <li v-for="project in unteamed" :key="project.id">
                <RouterLink
                  :to="projectHome(project)"
                  class="project-link"
                  :class="{ 'is-current': currentProject === project.key }"
                >
                  <span v-if="project.icon" class="entity-icon" aria-hidden="true">{{
                    project.icon
                  }}</span>
                  <span class="project-key" translate="no">{{ project.key }}</span>
                  {{ ' ' }}
                  <span class="project-name">{{ project.name }}</span>
                </RouterLink>
              </li>
            </ul>
          </section>

          <section class="workspace-section" :aria-labelledby="`${navId}-workspace`">
            <h2 :id="`${navId}-workspace`" class="section-label">{{ t('nav.workspace') }}</h2>
            <ul class="nav-list">
              <li>
                <RouterLink :to="{ name: 'initiatives' }" :class="{ 'is-current': inInitiatives }">
                  <MbIcon name="initiative" />
                  {{ t('initiatives.heading') }}
                </RouterLink>
              </li>
              <li>
                <RouterLink :to="{ name: 'roadmap' }">
                  <MbIcon name="roadmap" />
                  {{ t('roadmap.heading') }}
                </RouterLink>
              </li>
              <li>
                <RouterLink :to="{ name: 'views' }">
                  <MbIcon name="views" />
                  {{ t('viewsPage.heading') }}
                </RouterLink>
              </li>
              <li v-if="tracksTime">
                <RouterLink :to="{ name: 'timesheet' }">
                  <MbIcon name="clock" />
                  {{ t('timesheet.heading') }}
                </RouterLink>
              </li>
              <li>
                <RouterLink :to="{ name: 'teams' }" :class="{ 'is-current': inTeams }">
                  <MbIcon name="team" />
                  {{ t('teams.heading') }}
                </RouterLink>
              </li>
              <li>
                <RouterLink :to="{ name: 'team' }" :class="{ 'is-current': inPeople }">
                  <MbIcon name="people" />
                  {{ t('team.heading') }}
                </RouterLink>
              </li>
              <li v-if="openChanges.visible.value">
                <RouterLink :to="{ name: 'changes' }" :class="{ 'is-current': inChanges }">
                  <MbIcon name="review" />
                  {{ t('changes.heading') }}
                  <template v-if="openChanges.waiting.value > 0">
                    <span class="nav-count" aria-hidden="true">{{
                      openChanges.waiting.value
                    }}</span>
                    <span class="mb-visually-hidden">{{
                      t('nav.waitingChanges', { count: openChanges.waiting.value })
                    }}</span>
                  </template>
                </RouterLink>
              </li>
              <li v-if="account">
                <RouterLink :to="{ name: 'members' }" :class="{ 'is-current': inWorkspace }">
                  <MbIcon name="settings" />
                  {{ t('workspace.heading') }}
                </RouterLink>
              </li>
              <li>
                <RouterLink :to="{ name: 'preferences' }">
                  <MbIcon name="display" />
                  {{ t('preferences.heading') }}
                </RouterLink>
              </li>
            </ul>
          </section>
        </nav>
      </Teleport>
      <div class="shell-status">
        <SyncState />
        <UpdatePrompt />
      </div>
    </header>
    <main id="main" ref="main" class="app-main" tabindex="-1">
      <ErrorBoundary><RouterView /></ErrorBoundary>
      <MbToastRegion :label="t('toast.region')" :close-label="t('toast.close')" />
    </main>
    <!-- The phone bar: the three main destinations and New item, filled while it is the page's main action. -->
    <nav v-if="phone" ref="bottomBar" :aria-label="t('nav.main')" class="bottom-bar">
      <ul>
        <li>
          <RouterLink :to="{ name: 'inbox' }">
            <span class="bottom-icon">
              <MbIcon name="inbox" />
              <span v-if="unread > 0" class="bottom-count" aria-hidden="true">{{ unread }}</span>
            </span>
            <span class="bottom-label">{{ t('inbox.heading') }}</span>
            <span v-if="unread > 0" class="mb-visually-hidden">{{
              t('nav.unread', { count: unread })
            }}</span>
          </RouterLink>
        </li>
        <li>
          <RouterLink :to="{ name: 'home' }">
            <MbIcon name="my-work" />
            <span class="bottom-label">{{ t('home.heading') }}</span>
          </RouterLink>
        </li>
        <li>
          <RouterLink :to="{ name: 'search' }">
            <MbIcon name="search" />
            <span class="bottom-label">{{ t('search.heading') }}</span>
          </RouterLink>
        </li>
        <li>
          <NewItemButton ref="newItem" :project="projectOnScreen">
            <template #trigger="{ start }">
              <button
                type="button"
                class="bottom-new"
                :class="{ 'is-main': newItemVariant === 'highlight' }"
                @click="start"
              >
                <span class="bottom-new-circle"><MbIcon name="plus" /></span>
                <span class="bottom-label">{{ t('newItem.button') }}</span>
              </button>
            </template>
          </NewItemButton>
        </li>
      </ul>
    </nav>
  </div>
  <dialog
    v-if="phone"
    ref="drawer"
    class="drawer"
    :aria-label="t('nav.menu')"
    @click="onDrawerClick"
  >
    <div class="drawer-panel">
      <div class="drawer-head">
        <span class="brand" translate="no">
          <svg aria-hidden="true" focusable="false" viewBox="0 0 32 32" width="26" height="26">
            <path class="blade" d="M4 29V20Q4 14 10 14V29Z" />
            <path class="blade" d="M13 29V10Q13 3 19 3V29Z" />
            <path class="blade blade--light" d="M22 29V15Q22 9 28 9V29Z" />
          </svg>
          <span>meadowboard</span>
        </span>
        <MbIconButton icon="close" :label="t('nav.closeMenu')" @click="closeDrawer()" />
      </div>
      <div :id="`${navId}-drawer`" class="drawer-body"></div>
    </div>
  </dialog>
  <MbLiveRegion />
</template>

<style scoped>
.skip-link {
  position: absolute;
  inset-block-start: var(--mb-space-2);
  inset-inline-start: var(--mb-space-2);
  z-index: 20;
  display: inline-flex;
  align-items: center;
  min-block-size: var(--mb-control-md);
  padding-inline: var(--mb-space-4);
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-highlight);
  color: var(--mb-color-on-highlight);
  font-weight: 600;
  transform: translateY(-200%);
}

.skip-link:focus {
  transform: none;
}

.app-shell {
  display: grid;
  grid-template-areas: 'sidebar main';
  grid-template-columns: 14rem minmax(0, 1fr);
  min-block-size: 100vh;
  min-block-size: 100dvh;
}

.app-header {
  grid-area: sidebar;
}

.sidebar-new {
  inline-size: 100%;
}

.sidebar-new kbd {
  margin-inline-start: auto;
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
}

.app-main {
  grid-area: main;
}

/*
 * Sidebar at the inline end (a preference). Only the visual order changes: the DOM, and so
 * the reading and Tab order, stays navigation first, after the skip link.
 */
:root[data-sidebar='end'] .app-shell {
  grid-template-areas: 'main sidebar';
  grid-template-columns: minmax(0, 1fr) 14rem;
}

:root[data-sidebar='end'] .app-header {
  border-inline-start: 1px solid var(--mb-color-hairline);
  border-inline-end: 0;
}

.app-header {
  position: sticky;
  inset-block-start: 0;
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-5);
  box-sizing: border-box;
  block-size: 100vh;
  block-size: 100dvh;
  overflow-y: auto;
  padding-block: var(--mb-space-5);
  padding-inline: var(--mb-space-3);
  border-inline-end: 1px solid var(--mb-color-hairline);
  background-color: var(--mb-color-surface);
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
  align-self: flex-start;
  min-block-size: var(--mb-control-md);
  padding-inline: var(--mb-space-2);
  border-radius: var(--mb-radius-sm);
  color: var(--mb-color-text);
  font-family: var(--mb-font-display);
  font-size: 1.125rem;
  font-weight: 650;
  letter-spacing: -0.03em;
  text-decoration: none;
}

.identity {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  min-inline-size: 0;
}

/* The brand and workspace, with the button that hides the sidebar at the row's end. */
.shell-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--mb-space-2);
  min-inline-size: 0;
}

/*
 * A hidden sidebar (wide screens only) leaves a slim bar across the top: the button that shows
 * it again, the workspace mark, search and New item. The navigation stays in the page, hidden.
 */
.app-shell.is-collapsed {
  display: block;
}

/* It scrolls away with the page, as the narrow screens' top bar does, so it never covers focus. */
.is-collapsed .app-header {
  position: static;
  flex-direction: row;
  align-items: center;
  gap: var(--mb-space-3);
  block-size: auto;
  padding-block: var(--mb-space-2);
  border-inline: 0;
  border-block-end: 1px solid var(--mb-color-hairline);
}

.is-collapsed .shell-top {
  align-items: center;
}

/* The button (inside its tooltip wrapper) leads the bar, before the workspace mark. */
.is-collapsed .shell-top > :last-child {
  order: -1;
}

.is-collapsed .identity {
  flex-direction: row;
  align-items: center;
  gap: var(--mb-space-2);
}

.is-collapsed .app-nav {
  display: none;
}

.is-collapsed .app-header :deep(.palette-button) {
  inline-size: 20rem;
  max-inline-size: 100%;
  margin-inline-start: auto;
}

.is-collapsed .sidebar-new {
  inline-size: auto;
}

.is-collapsed .shell-status {
  flex-direction: row;
  margin-block-start: 0;
}

.workspace-name {
  overflow: hidden;
  max-inline-size: 100%;
  margin: 0;
  padding-inline: var(--mb-space-2);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.blade {
  fill: var(--mb-color-accent);
}

.blade--light {
  fill: var(--mb-color-person);
  opacity: 0.75;
}

.app-header :deep(.palette-button) {
  inline-size: 100%;
}

.app-nav {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-4);
}

.nav-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
  margin: 0;
  padding: 0;
  list-style: none;
}

/*
 * A favourite's menu sits at the row's end. With a pointer it shows on hover or focus, so the
 * list stays calm; on touch screens it is always there.
 */
.favorite {
  position: relative;
}

.favorite-menu {
  position: absolute;
  inset-block-start: 50%;
  inset-inline-end: 0.125rem;
  translate: 0 -50%;
}

.favorite :deep(.mb-menu-button__trigger) {
  min-block-size: 1.5rem;
  min-inline-size: 1.5rem;
  padding: 0;
}

.favorite a {
  padding-inline-end: 1.75rem;
}

@media (hover: hover) {
  .favorite-menu {
    opacity: 0;
  }

  .favorite:hover .favorite-menu,
  .favorite:focus-within .favorite-menu,
  .favorite-menu:has([aria-expanded='true']) {
    opacity: 1;
  }
}

.nav-list.nested {
  margin-block-start: 1px;
}

.section-label {
  display: flex;
  align-items: center;
  min-block-size: 1.5rem;
  margin: 0;
  padding-inline: var(--mb-space-2);
  color: var(--mb-color-text-subtle);
  font-family: inherit;
  font-size: var(--mb-font-size-xs);
  font-weight: 600;
  letter-spacing: normal;
}

/* Navigation items: muted at rest, ink on hover, a selected fill and weight when current. */
.nav-list a,
.team-toggle {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: var(--mb-row-height-nav, 1.75rem);
  padding-block: 0.125rem;
  padding-inline: var(--mb-space-2);
  border: 0;
  border-radius: var(--mb-radius-sm);
  background: none;
  color: var(--mb-color-text-muted);
  font: inherit;
  font-size: var(--mb-font-size-sm);
  font-weight: 500;
  text-align: start;
  text-decoration: none;
  cursor: pointer;
}

@media (hover: hover) {
  .nav-list a:hover,
  .team-toggle:hover {
    background-color: var(--mb-color-hover);
    color: var(--mb-color-text);
  }
}

.nav-count {
  margin-inline-start: auto;
  padding-inline: 0.375rem;
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-accent);
  color: var(--mb-color-on-accent);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
  font-weight: 600;
  line-height: 1.25rem;
}

@media (forced-colors: active) {
  .nav-count {
    border: 1px solid CanvasText;
  }
}

.nav-list a:active,
.team-toggle:active {
  background-color: var(--mb-color-pressed);
}

.nav-list a.router-link-active,
.nav-list a.is-current {
  background-color: var(--mb-color-selected);
  color: var(--mb-color-text);
  font-weight: 600;
}

.nested a {
  padding-inline-start: calc(var(--mb-space-2) + var(--mb-icon-size) + var(--mb-space-2));
}

.team-chevron {
  transition: transform var(--mb-duration-fast) var(--mb-ease-standard, ease);
}

.team-toggle[aria-expanded='true'] .team-chevron {
  transform: rotate(90deg);
}

[dir='rtl'] .team-toggle[aria-expanded='true'] .team-chevron {
  transform: scaleX(-1) rotate(90deg);
}

.project-key {
  flex: none;
  min-inline-size: 2.5rem;
  color: var(--mb-color-text-subtle);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
  font-weight: 500;
}

/* A project's or team's own emoji. Decorative: the name next to it says what it is. */
.entity-icon {
  flex: none;
  line-height: 1;
}

.project-name {
  min-inline-size: 0;
  overflow-wrap: anywhere;
}

.shell-status {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
  margin-block-start: auto;
  padding-inline: var(--mb-space-3);
}

.shell-status:empty {
  display: none;
}

.app-header :deep(.sync-state) {
  margin-inline-start: 0;
}

.app-main {
  /* Pages with a top bar pull it out to the edges with these. */
  --mb-page-gutter: max(
    clamp(var(--mb-space-4), 3vw, var(--mb-space-8)),
    env(safe-area-inset-left),
    env(safe-area-inset-right)
  );
  --mb-page-gutter-block: var(--mb-space-6);

  box-sizing: border-box;
  min-inline-size: 0;
  inline-size: 100%;
  max-inline-size: 110rem;
  padding-block: var(--mb-page-gutter-block) calc(var(--mb-space-8) + env(safe-area-inset-bottom));
  padding-inline: var(--mb-page-gutter);
}

.app-main:focus {
  outline: none;
}

/* On a wide screen the item panel beside a list takes room at the end instead of covering it. */
@media (width >= 80rem) {
  .app-main {
    padding-inline-end: calc(var(--mb-page-gutter) + var(--mb-peek-inline, 0px));
  }
}

.app-main :deep(h1) {
  margin-block: 0 var(--mb-space-4);
  font-size: var(--mb-font-size-display);
}

/* Narrow screens: the sidebar becomes a top bar and the project list moves to its page. */
@media (width < 60rem) {
  /* The sidebar becomes a bar across the top, so the side preference doesn't apply. */
  :root[data-sidebar='end'] .app-header {
    border-inline-start: 0;
  }

  .app-shell {
    display: block;
  }

  .app-header {
    position: static;
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--mb-space-2) var(--mb-space-3);
    block-size: auto;
    /* Clear the notch and rounded corners when installed full screen. */
    padding-block: max(var(--mb-space-2), env(safe-area-inset-top)) var(--mb-space-2);
    padding-inline: max(var(--mb-space-3), env(safe-area-inset-left), env(safe-area-inset-right));
    border-inline-end: 0;
    border-block-end: 1px solid var(--mb-color-hairline);
  }

  .app-header :deep(.palette-button) {
    inline-size: auto;
    margin-inline-start: auto;
  }

  /* Ctrl K means little on a phone, and the name needs the room. */
  .app-header :deep(.palette-button kbd) {
    display: none;
  }

  .identity {
    min-inline-size: 0;
  }

  /* The sidebar can't be hidden here, so its brand row joins the top bar as it is. */
  .shell-top {
    display: contents;
  }
}

/* On the narrowest phones the mark stands for the name. */
@media (width < 22.5rem) {
  .brand > span {
    display: none;
  }
}

/* Between phone and desktop widths the destinations sit in the top bar. */
@media (40rem <= width < 60rem) {
  .app-nav {
    flex-basis: 100%;
  }

  /* The destinations stay in the bar as one row; projects have their own page. */
  .app-nav {
    flex-direction: row;
    flex-wrap: wrap;
    gap: 1px;
  }

  .project-section {
    display: none;
  }

  /* Still names the section through aria-labelledby, which reads hidden text. */
  .workspace-section .section-label {
    display: none;
  }

  .app-nav .nav-list {
    flex-direction: row;
    flex-wrap: wrap;
  }

  .app-nav .nav-list a {
    inline-size: auto;
    min-block-size: var(--mb-control-md);
  }

  .shell-status {
    flex-direction: row;
    flex-wrap: wrap;
    column-gap: var(--mb-space-4);
    flex-basis: 100%;
    margin-block-start: 0;
  }
}

/* Phones: a compact top bar, the navigation in a drawer, the main destinations at the bottom. */
@media (width < 40rem) {
  .app-header {
    gap: var(--mb-space-1);
    padding-inline: max(var(--mb-space-2), env(safe-area-inset-left))
      max(var(--mb-space-2), env(safe-area-inset-right));
  }

  /* One line: the mark, then the workspace's name, or the wordmark until it has one. */
  .identity {
    flex: 1 1 0;
    flex-direction: row;
    align-items: center;
  }

  .is-named .brand {
    flex: none;
    padding-inline-end: 0;
  }

  .is-named .brand > span {
    display: none;
  }

  .workspace-name {
    color: var(--mb-color-text);
  }

  /* Search has its own place in the bottom bar, so here the button is only its icon. */
  .app-header :deep(.palette-button) {
    position: relative;
    justify-content: center;
    inline-size: var(--mb-control-md);
    padding: 0;
    border-color: transparent;
    background-color: transparent;
    box-shadow: none;
  }

  /* The words still name the button, but take no room and never widen the page. */
  .app-header :deep(.palette-button > span) {
    position: absolute;
    inset-inline-end: 0;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  /* Waiting changes, being offline and a new version stay in view, on a line of their own. */
  .shell-status {
    flex-direction: row;
    flex-wrap: wrap;
    column-gap: var(--mb-space-4);
    flex-basis: 100%;
    margin-block-start: 0;
  }

  /* The skip link takes its own line above the top bar, so it covers none of its buttons. */
  .skip-link:focus {
    position: static;
    display: flex;
    justify-content: center;
    margin: var(--mb-space-2);
  }

  .app-main {
    padding-block-end: calc(
      var(--mb-bottom-bar-height) + var(--mb-space-8) + env(safe-area-inset-bottom)
    );
  }
}

/*
 * Toasts rise above a bar docked at the end of the viewport (such as the bulk bar), and above
 * the phone bar, instead of covering them. The clamp() adds the docked bar's own gap only while
 * there is one: it is 0 when --mb-docked-end is 0.
 */
.app-shell {
  --mb-docked-gap: clamp(0px, var(--mb-docked-end, 0px) * 100, var(--mb-space-6));
  --mb-toast-offset: calc(var(--mb-docked-end, 0px) + var(--mb-docked-gap));
}

@media (width < 40rem) {
  .app-shell {
    --mb-docked-gap: clamp(0px, var(--mb-docked-end, 0px) * 100, var(--mb-space-8));
    --mb-toast-offset: calc(
      var(--mb-bottom-bar-height) + var(--mb-docked-end, 0px) + var(--mb-docked-gap)
    );
  }
}

.bottom-bar {
  position: fixed;
  inset-block-end: 0;
  inset-inline: 0;
  z-index: 5;
  padding-block-end: env(safe-area-inset-bottom);
  padding-inline: env(safe-area-inset-left) env(safe-area-inset-right);
  border-block-start: 1px solid var(--mb-color-hairline);
  background-color: var(--mb-color-bg);
}

/* The on-screen keyboard takes much of the screen, so the bar steps aside while a text field has
   focus on a touch screen, and the field keeps the room. Fields in dialogs and popovers are left
   out: those cover the bar already, and New item's dialog lives inside the bar. The bar comes back
   a moment after the field loses focus, once the keyboard has gone, so a tap on a button just
   above the keyboard is not caught by the bar appearing under the finger. */
@media (pointer: coarse) {
  .bottom-bar {
    transition: visibility 0s 0.25s;
  }

  .app-shell:has(
      :is(
          input:not(
            [type='checkbox'],
            [type='radio'],
            [type='range'],
            [type='color'],
            [type='file'],
            [type='button'],
            [type='submit'],
            [type='reset'],
            [type='image']
          ),
          textarea,
          [contenteditable]:not([contenteditable='false'])
        ):focus:not(dialog *, [popover] *, .bottom-bar *)
    )
    .bottom-bar {
    visibility: hidden;
    transition-delay: 0s;
  }
}

.bottom-bar ul {
  display: grid;
  grid-auto-columns: 1fr;
  grid-auto-flow: column;
  margin: 0;
  padding: 0;
  list-style: none;
}

.bottom-bar a {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.125rem;
  min-block-size: var(--mb-bottom-bar-height);
  padding-inline: var(--mb-space-1);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 500;
  text-align: center;
  text-decoration: none;

  --mb-icon-size: 1.25rem;
}

.bottom-bar a:active {
  background-color: var(--mb-color-pressed);
}

/* New item is an action, not a destination. */
.bottom-new {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.125rem;
  inline-size: 100%;
  min-block-size: var(--mb-bottom-bar-height);
  margin: 0;
  padding-block: 0.25rem;
  padding-inline: var(--mb-space-1);
  border: 0;
  background: none;
  color: var(--mb-color-text-muted);
  font: inherit;
  font-size: var(--mb-font-size-xs);
  font-weight: 500;
  cursor: pointer;
  user-select: none;
  -webkit-tap-highlight-color: transparent;

  --mb-icon-size: 1.25rem;
}

.bottom-new-circle {
  display: inline-grid;
  place-items: center;
  inline-size: 3rem;
  block-size: 1.5rem;
  /* The pill is taller than the other icons; this keeps the labels on one line. */
  margin-block: -0.125rem;
  border-radius: var(--mb-radius-pill);
}

/* Filled while it is the page's one main action; plain where the page has its own. */
.bottom-new.is-main .bottom-new-circle {
  background-color: var(--mb-color-highlight);
  box-shadow: inset 0 0 0 1px var(--mb-color-highlight-edge);
  color: var(--mb-color-on-highlight);
}

.bottom-new.is-main:active .bottom-new-circle {
  background-color: var(--mb-color-highlight-hover);
}

.bottom-new:focus-visible {
  outline: none;
}

.bottom-new:focus-visible .bottom-new-circle {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: 2px;
}

/* The current destination: ink, weight and a short accent bar above the icon. */
.bottom-bar a.router-link-active,
.bottom-bar a.is-current {
  color: var(--mb-color-text);
  font-weight: 600;
}

.bottom-bar a.router-link-active::before,
.bottom-bar a.is-current::before {
  position: absolute;
  inset-block-start: 0;
  inline-size: 1.5rem;
  block-size: 0.1875rem;
  border-end-start-radius: 0.1875rem;
  border-end-end-radius: 0.1875rem;
  background-color: var(--mb-color-accent);
  content: '';
}

.bottom-icon {
  position: relative;
  display: inline-flex;
}

.bottom-count {
  position: absolute;
  inset-block-start: -0.375rem;
  inset-inline-start: 0.875rem;
  min-inline-size: 1rem;
  padding-inline: 0.25rem;
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-accent);
  color: var(--mb-color-on-accent);
  font-family: var(--mb-font-mono);
  font-size: 0.6875rem;
  font-weight: 600;
  line-height: 1rem;
  text-align: center;
}

.bottom-label {
  overflow-wrap: anywhere;
}

.drawer-toggle {
  position: relative;
  display: inline-flex;
  flex: none;
}

.drawer-dot {
  position: absolute;
  inset-block-start: 0.1875rem;
  inset-inline-end: 0.1875rem;
  inline-size: 0.5rem;
  block-size: 0.5rem;
  border: 2px solid var(--mb-color-surface);
  border-radius: 50%;
  background-color: var(--mb-color-accent);
  pointer-events: none;
}

/* The drawer: the whole sidebar as a modal panel from the inline start. */
.drawer {
  box-sizing: border-box;
  inline-size: 85vw;
  max-inline-size: 20rem;
  block-size: 100dvh;
  max-block-size: none;
  margin: 0;
  margin-inline-end: auto;
  padding: 0;
  border: 0;
  border-inline-end: 1px solid var(--mb-color-hairline);
  background-color: var(--mb-color-surface);
  color: var(--mb-color-text);
  box-shadow: var(--mb-shadow-3, none);
  overscroll-behavior: contain;
}

.drawer::backdrop {
  background-color: rgb(10 17 13 / 0.55);
}

.drawer-panel {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-4);
  box-sizing: border-box;
  min-block-size: 100%;
  padding-block: max(var(--mb-space-3), env(safe-area-inset-top))
    max(var(--mb-space-4), env(safe-area-inset-bottom));
  padding-inline: max(var(--mb-space-3), env(safe-area-inset-left)) var(--mb-space-3);
}

.drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2);
}

.drawer-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: var(--mb-space-5);
}

/* The bottom bar already has these destinations. */
.drawer-body .in-bar {
  display: none;
}

.drawer-body .nav-list a,
.drawer-body .team-toggle {
  min-block-size: var(--mb-control-md);
}

@media (forced-colors: active) {
  .bottom-bar a.router-link-active::before,
  .bottom-bar a.is-current::before {
    background-color: Highlight;
  }

  .drawer {
    border-inline-end: 1px solid CanvasText;
  }

  .drawer-dot {
    background-color: Highlight;
  }

  .bottom-new-circle {
    border: 1px solid ButtonText;
    background-color: ButtonFace;
    color: ButtonText;
  }
}

@media (forced-colors: active) {
  .nav-list a.router-link-active,
  .nav-list a.is-current {
    outline: 2px solid Highlight;
  }

  .blade {
    fill: CanvasText;
  }
}
</style>
