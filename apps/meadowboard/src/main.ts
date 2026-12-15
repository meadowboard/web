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
import { listenForInstallOffer } from './install.ts';
import { registerServiceWorker } from './pwa.ts';
import { createAppRouter } from './router.ts';
import { provideAccount, purgeSignedOutData, signOut } from './connection/account.ts';
import { safeReturnPath } from './connection/passkey.ts';
import SignInView from './connection/SignInView.vue';
import {
  accountDatabase,
  connect,
  planStart,
  probeServer,
  rememberAccount,
  type Me,
} from './connection/server.ts';
import { openDemoEngine, openLocalEngine } from './workspace/local.ts';
import { createWorkspace } from './workspace/index.ts';
import { reportSyncStatus, setSyncRetry } from './sync-status.ts';

// The browser offers installing the app soon after load; keep the offer for Preferences.
listenForInstallOffer();

// Theme and density apply before the first paint, so the page doesn't flash.
const preferences = usePreferences();
// `?locale=` overrides the chosen language, e.g. `?locale=en-XA` for the pseudo-locale.
const requested = new URLSearchParams(location.search).get('locale');
const locale = requested
  ? negotiateLocale([requested])
  : preferredLocale(preferences, navigator.languages);
// `vp build --mode demo` (`pnpm demo`) starts with sample data and no server. Otherwise the app
// asks the server who is signed in: it then syncs that account, shows sign-in, or, without a
// server, keeps data on this device only.
const demo = import.meta.env.MODE === 'demo';
// Public project pages (`/p/<key>`) and their embeds (`/embed/<key>`) are for anyone with the
// link: they read without signing in and never open this device's account data.
const publicPage = /^\/(p|embed)\/[^/]+/.test(location.pathname);
const [messages, plan] = await Promise.all([
  loadMessages(locale),
  demo || publicPage
    ? undefined
    : // Data of accounts that signed out is deleted before anything opens it.
      purgeSignedOutData()
        .then(() => probeServer())
        .then((state) => planStart(state, location.host)),
]);

document.documentElement.lang = locale;
const i18n = createI18n({ locale, messages });

// `/sign-in/again?return_to=…` lets a signed-in person confirm who they are before a sensitive
// change, such as adding a passkey, then returns them.
const again =
  location.pathname === '/sign-in/again'
    ? { returnTo: safeReturnPath(new URLSearchParams(location.search).get('return_to')) }
    : undefined;

if (publicPage) {
  const { mountPublic } = await import('./public/mount.ts');
  mountPublic(i18n);
} else if (plan?.kind === 'sign-in' || (again && plan?.kind === 'account')) {
  createApp(SignInView, {
    again,
    onSignedIn: (me: Me) => {
      rememberAccount({ host: location.host, actorId: me.actor.id });
      // Back to the page that needed sign-in; from /sign-in itself, to the start page.
      if (again) location.assign(again.returnTo);
      else if (location.pathname.startsWith('/sign-in')) location.assign('/');
      else location.reload();
    },
  })
    .use(i18n)
    .mount('#app');
} else {
  const engine = demo
    ? await openDemoEngine()
    : plan?.kind === 'account'
      ? await openLocalEngine({
          database: accountDatabase(plan.account),
          actorId: plan.account.actorId,
        })
      : await openLocalEngine();
  if (plan?.kind === 'account') {
    // A rejected session (signed out elsewhere, or expired) goes back to sign-in.
    const connection = await connect(engine, {
      onStatus: (status) => {
        reportSyncStatus(status);
        if (status === 'unauthorized') location.reload();
      },
    });
    setSyncRetry(() => void connection.stream.start());
  }
  const app = createApp(App).use(i18n).use(createWorkspace(engine)).use(createAppRouter());
  if (plan?.kind === 'account') {
    const { account } = plan;
    provideAccount(app, { account, signOut: (everywhere) => signOut(account, fetch, everywhere) });
  }
  app.mount('#app');
}

registerServiceWorker();
