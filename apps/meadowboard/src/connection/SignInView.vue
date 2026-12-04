<script setup lang="ts">
import { announce, MbButton, MbLiveRegion, MbTextField } from '@meadowboard/ui';
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import type { Me } from './server.ts';
import { useEmailCodeSignIn } from './sign-in.ts';

const props = defineProps<{ fetch?: typeof fetch }>();
const emit = defineEmits<{ signedIn: [me: Me] }>();
const { t } = useI18n();
usePageTitle(() => t('signIn.title'));

const { step, email, code, busy, error, requestCode, verify, changeEmail } = useEmailCodeSignIn(
  props.fetch,
);
const form = ref<HTMLFormElement>();

const errorText = computed(() => (error.value ? t(`signIn.error.${error.value}`) : undefined));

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
    <h1>{{ t('signIn.heading') }}</h1>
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
      />
      <MbButton type="submit" variant="primary" size="lg" :busy="busy" class="submit">
        {{ step === 'email' ? t('signIn.sendCode') : t('signIn.signIn') }}
      </MbButton>
    </form>
    <div v-if="step === 'code'" class="secondary">
      <MbButton variant="quiet" :busy="busy" @click="resend">{{ t('signIn.resend') }}</MbButton>
      <MbButton variant="quiet" @click="changeEmail">{{ t('signIn.changeEmail') }}</MbButton>
    </div>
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

.submit {
  inline-size: 100%;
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
