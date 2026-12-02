import '@meadowboard/ui/tokens.css';
import '@meadowboard/ui/base.css';
import { createApp } from 'vue';
import App from './App.vue';
import { createI18n, loadMessages, negotiateLocale } from './i18n/index.ts';
import { registerServiceWorker } from './pwa.ts';

// `?locale=` overrides the browser's languages, e.g. `?locale=en-XA` for the pseudo-locale.
const requested = new URLSearchParams(location.search).get('locale');
const locale = negotiateLocale(requested ? [requested] : navigator.languages);
const messages = await loadMessages(locale);

document.documentElement.lang = locale;

createApp(App).use(createI18n({ locale, messages })).mount('#app');

registerServiceWorker();
