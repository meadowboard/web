<script setup lang="ts">
import { announce, MbButton, MbLiveRegion, MbTextField } from '@meadowboard/ui';
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import type { Me } from './server.ts';
import {
  listOidcProviders,
  oidcErrorFrom,
  oidcStartUrl,
  passkeysSupported,
  signInWithPasskey,
  type OidcProvider,
} from './passkey.ts';
import { useEmailCodeSignIn } from './sign-in.ts';

const props = defineProps<{
  fetch?: typeof fetch;
  /** Defaults to `navigator.credentials`; tests pass a fake. */
  credentials?: Pick<CredentialsContainer, 'get'>;
  /** Defaults to the page's own; tests pass a fake. */
  location?: Pick<Location, 'pathname' | 'search'>;
  /**
   * Set when a signed-in person confirms who they are before a sensitive change, such as adding
   * a passkey; signing in then returns to `returnTo`.
   */
  again?: { returnTo: string };
}>();
const emit = defineEmits<{ signedIn: [me: Me] }>();
const { t } = useI18n();
usePageTitle(() => t(props.again ? 'signIn.again.title' : 'signIn.title'));

const { step, email, code, busy, error, requestCode, verify, changeEmail } = useEmailCodeSignIn(
  props.fetch,
);
const form = ref<HTMLFormElement>();

const errorText = computed(() => (error.value ? t(`signIn.error.${error.value}`) : undefined));

const here = props.location ?? window.location;
/** Where to go after signing in: back here, unless here is the sign-in page itself. */
const returnTo =
  props.again?.returnTo ?? (here.pathname.startsWith('/sign-in') ? '/' : here.pathname);

/** An error from another way of signing in (passkey or OIDC), shown above them. */
const otherError = ref<string | undefined>(oidcErrorFrom(here.search));
const providers = ref<OidcProvider[]>([]);
const canUsePasskey = props.credentials !== undefined || passkeysSupported();
const passkeyBusy = ref(false);

onMounted(async () => {
  if (otherError.value)
    announce(t(`signIn.error.${otherError.value}`), { politeness: 'assertive' });
  providers.value = await listOidcProviders(props.fetch);
});

async function usePasskey() {
  if (passkeyBusy.value) return;
  passkeyBusy.value = true;
  otherError.value = undefined;
  try {
    const outcome = await signInWithPasskey(props.fetch, props.credentials);
    if (outcome.kind === 'signed-in') emit('signedIn', outcome.me);
    else if (outcome.kind === 'error') {
      otherError.value = outcome.error;
      announce(t(`signIn.error.${outcome.error}`), { politeness: 'assertive' });
    }
  } finally {
    passkeyBusy.value = false;
  }
}

async function submit() {
  if (step.value === 'email') {
    await requestCode();
  } else {
    const me = await verify();
    if (me) emit('signedIn', me);
  }
  if (error.value) form.value?.querySelector<HTMLInputElement>('input')?.focus();
}

// Each step has one field; move focus to it and say where the code went.
watch(step, async (now) => {
  await nextTick();
  form.value?.querySelector<HTMLInputElement>('input')?.focus();
  if (now === 'code') announce(t('signIn.codeSent', { email: email.value }));
});

async function resend() {
  await requestCode();
  if (error.value) form.value?.querySelector<HTMLInputElement>('input')?.focus();
  else announce(t('signIn.codeSent', { email: email.value }));
}
</script>

<template>
  <main id="main" class="sign-in">
    <svg
      class="logo"
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 32 32"
      width="40"
      height="40"
    >
      <path class="blade" d="M4 29V20Q4 14 10 14V29Z" />
      <path class="blade" d="M13 29V10Q13 3 19 3V29Z" />
      <path class="blade blade--light" d="M22 29V15Q22 9 28 9V29Z" />
    </svg>
    <h1>{{ t(again ? 'signIn.again.heading' : 'signIn.heading') }}</h1>
    <p v-if="again && step === 'email'" class="lead">{{ t('signIn.again.lead') }}</p>
    <p v-if="otherError" class="other-error">{{ t(`signIn.error.${otherError}`) }}</p>
    <div v-if="step === 'email' && (canUsePasskey || providers.length > 0)" class="other-ways">
      <MbButton
        v-if="canUsePasskey"
        variant="secondary"
        size="lg"
        :busy="passkeyBusy"
        class="wide"
        @click="usePasskey"
        >{{ t('signIn.passkey') }}</MbButton
      >
      <a
        v-for="provider in providers"
        :key="provider.id"
        class="provider"
        :href="oidcStartUrl(provider, returnTo)"
        >{{ t('signIn.withProvider', { provider: provider.name }) }}</a
      >
      <p class="or" aria-hidden="true">{{ t('signIn.or') }}</p>
    </div>
    <p v-if="step === 'code'" class="lead">
      {{ t('signIn.codeLead', { email }) }}
    </p>
    <form ref="form" novalidate @submit.prevent="submit">
      <MbTextField
        v-if="step === 'email'"
        v-model="email"
        type="email"
        :label="t('signIn.email')"
        :error="errorText"
        autocomplete="email"
        autocapitalize="off"
        enterkeyhint="go"
        required
        autofocus
      />
      <MbTextField
        v-else
        v-model="code"
        :label="t('signIn.code')"
        :description="t('signIn.codeHelp')"
        :error="errorText"
        autocomplete="one-time-code"
        autocapitalize="characters"
        spellcheck="false"
        required
        enterkeyhint="go"
      />
      <MbButton type="submit" variant="primary" size="lg" :busy="busy" class="wide">
        {{ step === 'email' ? t('signIn.sendCode') : t('signIn.signIn') }}
      </MbButton>
    </form>
    <div v-if="step === 'code'" class="secondary">
      <MbButton variant="quiet" :busy="busy" @click="resend">{{ t('signIn.resend') }}</MbButton>
      <MbButton variant="quiet" @click="changeEmail">{{ t('signIn.changeEmail') }}</MbButton>
    </div>
    <a v-if="again" class="back" :href="again.returnTo">{{ t('signIn.again.cancel') }}</a>
  </main>
  <MbLiveRegion />
</template>

<style scoped>
.sign-in {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-4);
  inline-size: 100%;
  max-inline-size: 24rem;
  min-block-size: 100dvh;
  margin-inline: auto;
  padding-block: var(--mb-space-8, 4rem);
  padding-inline: var(--mb-space-4);
  justify-content: center;
}

h1 {
  margin: 0;
  font-family: var(--mb-font-display);
}

.lead {
  margin: 0;
  color: var(--mb-color-text-muted);
  overflow-wrap: anywhere;
}

form {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-4);
}

.wide {
  inline-size: 100%;
}

.back {
  align-self: center;
  min-block-size: 24px;
}

.other-error {
  margin: 0;
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border-inline-start: 3px solid var(--mb-color-danger);
  color: var(--mb-color-text);
}

.other-ways {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-3);
}

/* A link that starts a sign-in elsewhere, drawn like a secondary button. */
.provider {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  min-block-size: var(--mb-control-lg);
  padding-inline: var(--mb-space-4);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  color: var(--mb-color-text);
  font-weight: 600;
  text-decoration: none;
}

@media (hover: hover) {
  .provider:hover {
    background-color: var(--mb-color-hover, var(--mb-color-raised));
  }
}

.provider:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.or {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  text-align: center;
}

.secondary {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
}

.blade {
  fill: var(--mb-color-accent);
}

.blade--light {
  fill: var(--mb-color-person);
  opacity: 0.75;
}
</style>
