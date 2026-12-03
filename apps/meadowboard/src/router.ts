import { createRouter, createWebHistory, type Router, type RouterHistory } from 'vue-router';

export function createAppRouter(history: RouterHistory = createWebHistory()): Router {
  return createRouter({
    history,
    routes: [
      // Keep the query (such as `?locale=`) when redirecting.
      { path: '/', redirect: (to) => ({ name: 'projects', query: to.query }) },
      {
        path: '/projects',
        name: 'projects',
        component: () => import('./views/ProjectsView.vue'),
      },
      {
        path: '/projects/:projectKey',
        name: 'project',
        component: () => import('./views/ProjectView.vue'),
        props: true,
      },
      {
        path: '/projects/:projectKey/board',
        name: 'board',
        component: () => import('./views/BoardView.vue'),
        props: true,
      },
      {
        path: '/projects/:projectKey/settings',
        name: 'settings',
        component: () => import('./views/ProjectSettingsView.vue'),
        props: true,
      },
      {
        path: '/projects/:projectKey/items/:itemId',
        name: 'item',
        component: () => import('./views/ItemView.vue'),
        props: true,
      },
      {
        path: '/search',
        name: 'search',
        component: () => import('./views/SearchView.vue'),
      },
      {
        path: '/:path(.*)*',
        name: 'not-found',
        component: () => import('./views/NotFoundView.vue'),
      },
    ],
  });
}
