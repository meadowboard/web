import { createRouter, createWebHistory, type Router, type RouterHistory } from 'vue-router';

/**
 * Public pages live under `/p/<project key>`, and their embeds for other sites under
 * `/embed/<project key>`. None of them needs an account.
 */
export function createPublicRouter(history: RouterHistory = createWebHistory()): Router {
  const router = createRouter({
    history,
    routes: [
      {
        path: '/p/:projectKey',
        component: () => import('./PublicProjectPage.vue'),
        props: true,
        children: [
          {
            path: '',
            name: 'public-roadmap',
            component: () => import('./PublicRoadmap.vue'),
          },
          {
            path: 'board',
            name: 'public-board',
            component: () => import('./PublicBoard.vue'),
          },
          {
            path: 'items/:number(\\d+)',
            name: 'public-item',
            component: () => import('./PublicItem.vue'),
            props: true,
          },
        ],
      },
      {
        path: '/embed/:projectKey',
        component: () => import('./EmbedPage.vue'),
        props: true,
        children: [
          { path: '', redirect: { name: 'embed-roadmap' } },
          {
            path: 'roadmap',
            name: 'embed-roadmap',
            component: () => import('./PublicRoadmap.vue'),
          },
          { path: 'board', name: 'embed-board', component: () => import('./PublicBoard.vue') },
        ],
      },
      {
        path: '/embed/:projectKey/:rest(.*)*',
        redirect: (to) => ({ name: 'embed-roadmap', params: { projectKey: to.params.projectKey } }),
      },
      // Anything else under /p/ leads to the project's roadmap, if there is one.
      {
        path: '/p/:projectKey/:rest(.*)*',
        redirect: (to) => ({
          name: 'public-roadmap',
          params: { projectKey: to.params.projectKey },
        }),
      },
    ],
    scrollBehavior: (to, from, saved) => saved ?? (to.path === from.path ? undefined : { top: 0 }),
  });
  // After moving to another page, focus its main heading so screen readers announce it and
  // keyboard users start from the top of the new content.
  router.afterEach(async (to, from) => {
    if (!from.matched.length || to.path === from.path) return;
    // Roadmap and Board are views of the same page: focus stays on the link that switched them.
    if (to.name !== 'public-item' && from.name !== 'public-item') return;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const main = document.getElementById('main');
    (document.querySelector<HTMLElement>('h1[tabindex="-1"]') ?? main)?.focus({
      preventScroll: true,
    });
  });
  return router;
}
