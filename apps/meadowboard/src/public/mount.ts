import { createApp } from 'vue';
import type { I18n } from '../i18n/index.ts';
import PublicApp from './PublicApp.vue';
import { createPublicRouter } from './router.ts';

/** Starts the public pages: no account, no local database and no sync, only reads. */
export function mountPublic(i18n: I18n, target = '#app'): void {
  createApp(PublicApp).use(i18n).use(createPublicRouter()).mount(target);
}
