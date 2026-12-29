import { createRouter, createWebHistory, type Router, type RouterHistory } from 'vue-router';

export function createAppRouter(history: RouterHistory = createWebHistory()): Router {
  return createRouter({
    history,
    routes: [
      // Sign-in is shown outside the app; once signed in, its address leads to the start page.
      {
        path: '/sign-in',
        redirect: (to) => ({ name: 'home', query: { locale: to.query.locale } }),
      },
      {
        path: '/',
        name: 'home',
        component: () => import('./views/ForYouView.vue'),
      },
      {
        path: '/projects',
        name: 'projects',
        component: () => import('./views/ProjectsView.vue'),
      },
      {
        path: '/timesheet',
        name: 'timesheet',
        component: () => import('./views/TimesheetView.vue'),
      },
      {
        path: '/projects/:projectKey',
        name: 'project',
        component: () => import('./views/ProjectView.vue'),
        props: true,
      },
      {
        path: '/projects/:projectKey/queues',
        name: 'queues',
        component: () => import('./views/ProjectQueuesView.vue'),
        props: true,
      },
      {
        path: '/projects/:projectKey/backlog',
        name: 'backlog',
        component: () => import('./views/ProjectView.vue'),
        props: (route) => ({ projectKey: route.params.projectKey, backlog: true }),
      },
      {
        path: '/projects/:projectKey/board',
        name: 'board',
        component: () => import('./views/BoardView.vue'),
        props: true,
      },
      {
        path: '/projects/:projectKey/table',
        name: 'table',
        component: () => import('./views/TableView.vue'),
        props: true,
      },
      {
        path: '/projects/:projectKey/timeline',
        name: 'timeline',
        component: () => import('./views/TimelineView.vue'),
        props: true,
      },
      {
        path: '/projects/:projectKey/calendar',
        name: 'calendar',
        component: () => import('./views/CalendarView.vue'),
        props: true,
      },
      {
        path: '/projects/:projectKey/settings',
        name: 'settings',
        component: () => import('./views/ProjectSettingsView.vue'),
        props: true,
      },
      {
        path: '/projects/:projectKey/cycles',
        name: 'cycles',
        component: () => import('./views/CyclesView.vue'),
        props: true,
      },
      {
        path: '/projects/:projectKey/releases',
        name: 'releases',
        component: () => import('./views/ReleasesView.vue'),
        props: true,
      },
      {
        path: '/projects/:projectKey/updates',
        name: 'project-updates',
        component: () => import('./views/ProjectUpdatesView.vue'),
        props: true,
      },
      {
        path: '/projects/:projectKey/docs',
        name: 'documents',
        component: () => import('./views/DocumentsView.vue'),
        props: true,
      },
      {
        path: '/projects/:projectKey/docs/:documentId',
        name: 'document',
        component: () => import('./views/DocumentView.vue'),
        props: true,
      },
      {
        path: '/projects/:projectKey/insights',
        name: 'insights',
        component: () => import('./views/InsightsView.vue'),
        props: true,
      },
      {
        path: '/projects/:projectKey/items/:itemId',
        name: 'item',
        component: () => import('./views/ItemView.vue'),
        props: true,
      },
      {
        path: '/team',
        name: 'team',
        component: () => import('./views/TeamView.vue'),
      },
      {
        path: '/team/:actorId',
        name: 'actor',
        component: () => import('./views/ActorView.vue'),
        props: true,
      },
      {
        path: '/teams',
        name: 'teams',
        component: () => import('./views/TeamsView.vue'),
      },
      {
        path: '/teams/:teamKey',
        name: 'team-page',
        component: () => import('./views/TeamPageView.vue'),
        props: true,
      },
      {
        path: '/teams/:teamKey/insights',
        name: 'team-insights',
        component: () => import('./views/InsightsView.vue'),
        props: true,
      },
      {
        path: '/initiatives',
        name: 'initiatives',
        component: () => import('./views/InitiativesView.vue'),
      },
      {
        path: '/initiatives/:initiativeId',
        name: 'initiative',
        component: () => import('./views/InitiativeView.vue'),
        props: true,
      },
      {
        path: '/roadmap',
        name: 'roadmap',
        component: () => import('./views/TimelineView.vue'),
      },
      {
        path: '/views',
        name: 'views',
        component: () => import('./views/SavedViewsView.vue'),
      },
      {
        path: '/inbox',
        name: 'inbox',
        component: () => import('./views/InboxView.vue'),
      },
      {
        path: '/items/:reference',
        name: 'item-reference',
        component: () => import('./views/ItemReference.vue'),
        props: true,
      },
      {
        path: '/search',
        name: 'search',
        component: () => import('./views/SearchView.vue'),
      },
      {
        path: '/setup',
        name: 'setup',
        component: () => import('./setup/SetupView.vue'),
      },
      {
        path: '/setup/playbooks/:playbookId',
        name: 'playbook',
        component: () => import('./setup/PlaybookView.vue'),
        props: true,
      },
      {
        path: '/changes',
        name: 'changes',
        component: () => import('./changes/ChangesView.vue'),
      },
      {
        path: '/changes/:changeSetId',
        name: 'change-set',
        component: () => import('./changes/ChangeSetView.vue'),
        props: true,
      },
      {
        path: '/setup/assistant',
        name: 'setup-assistant',
        component: () => import('./setup/AssistantView.vue'),
      },
      {
        path: '/fields',
        name: 'fields',
        component: () => import('./fields/FieldsView.vue'),
      },
      {
        path: '/automations',
        name: 'automations',
        component: () => import('./automations/AutomationsView.vue'),
      },
      {
        path: '/general',
        name: 'general',
        component: () => import('./views/GeneralView.vue'),
      },
      {
        path: '/erasure',
        name: 'erasure',
        component: () => import('./views/ErasureView.vue'),
      },
      {
        path: '/members',
        name: 'members',
        component: () => import('./views/MembersView.vue'),
      },
      {
        path: '/agents',
        name: 'agents',
        component: () => import('./views/AgentsView.vue'),
      },
      {
        path: '/apps',
        name: 'apps',
        component: () => import('./views/AppsView.vue'),
      },
      {
        path: '/apps/:appId/settings',
        name: 'app-settings',
        component: () => import('./views/AppSettingsView.vue'),
        props: true,
      },
      {
        path: '/export',
        name: 'export',
        component: () => import('./views/DataView.vue'),
      },
      {
        path: '/models',
        name: 'models',
        component: () => import('./views/ModelsView.vue'),
      },
      {
        path: '/sign-in-providers',
        name: 'signInProviders',
        component: () => import('./views/SignInProvidersView.vue'),
      },
      {
        path: '/preferences',
        name: 'preferences',
        component: () => import('./views/PreferencesView.vue'),
      },
      // The consent page of the OAuth authorization code flow; the server sends people here.
      {
        path: '/authorize',
        name: 'authorize',
        component: () => import('./views/AuthorizeView.vue'),
      },
      {
        path: '/:path(.*)*',
        name: 'not-found',
        component: () => import('./views/NotFoundView.vue'),
      },
    ],
  });
}
