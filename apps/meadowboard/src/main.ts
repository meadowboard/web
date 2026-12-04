// Self-hosted fonts, bundled with the app: nothing is loaded from a third party.
import '@fontsource-variable/geist/wght.css';
import '@fontsource-variable/geist-mono/wght.css';
import '@fontsource-variable/bricolage-grotesque/wght.css';
import '@meadowboard/ui/tokens.css';
import '@meadowboard/ui/base.css';
import './styles/app.css';
import { createApp } from 'vue';
import App from './App.vue';
import { createI18n, loadMessages, negotiateLocale } from './i18n/index.ts';
import { preferredLocale, usePreferences } from './preferences.ts';
import { registerServiceWorker } from './pwa.ts';
import { createAppRouter } from './router.ts';
import { openDemoEngine, openLocalEngine } from './workspace/local.ts';
import { createWorkspace } from './workspace/index.ts';

// Theme and density apply before the first paint, so the page doesn't flash.
const preferences = usePreferences();
// `?locale=` overrides the chosen language, e.g. `?locale=en-XA` for the pseudo-locale.
const requested = new URLSearchParams(location.search).get('locale');
const locale = requested
  ? negotiateLocale([requested])
  : preferredLocale(preferences, navigator.languages);
// `vp build --mode demo` (`pnpm demo`) starts with sample data; other builds leave it out.
const openEngine = import.meta.env.MODE === 'demo' ? openDemoEngine : openLocalEngine;
const [messages, engine] = await Promise.all([loadMessages(locale), openEngine()]);

document.documentElement.lang = locale;

createApp(App)
  .use(createI18n({ locale, messages }))
  .use(createWorkspace(engine))
  .use(createAppRouter())
  .mount('#app');

registerServiceWorker();
