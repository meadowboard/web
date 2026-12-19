<script setup lang="ts">
import { announce, MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { computed, nextTick, onMounted, ref, useId } from 'vue';
import { useAccount } from '../connection/account.ts';
import {
  addSsoProvider,
  listSsoProviders,
  removeSsoProvider,
  updateSsoProvider,
  type SsoProvider,
  type SsoProviderInput,
  type SsoProviders,
} from '../connection/sso.ts';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import SettingsLayout from './SettingsLayout.vue';

const { t, d } = useI18n();
const id = useId();
const account = useAccount();
usePageTitle(() => t('sso.heading'));

const list = ref<SsoProviders>();
/** `forbidden` for anyone but owners and admins. */
const loadProblem = ref<'forbidden' | 'failed'>();
const problem = ref<string>();
const busy = ref(false);

async function load() {
  const answer = await listSsoProviders();
  if (answer.kind === 'ok') list.value = answer.value;
  else loadProblem.value = answer.reasonKey === 'permission.denied' ? 'forbidden' : 'failed';
}
onMounted(() => {
  if (account) void load();
});

const date = (iso: string) => d(new Date(iso), { dateStyle: 'medium' });
const workspaceProviders = computed(
  () => list.value?.providers.filter((p) => p.source === 'workspace') ?? [],
);
const serverProviders = computed(
  () => list.value?.providers.filter((p) => p.source === 'deployment') ?? [],
);

/** Messages for the reasons the server can give; anything else is a generic failure. */
const REASONS: Record<string, string> = {
  'oidc_provider.unreachable': 'sso.error.unreachable',
  'oidc_provider.issuer_taken': 'sso.error.issuerTaken',
  'oidc_provider.issuer_not_allowed': 'sso.error.issuerNotAllowed',
  'oidc_provider.limit_reached': 'sso.error.limitReached',
  'oidc_provider.secret_key_missing': 'sso.error.secretKeyMissing',
  'oidc_provider.client_secret_unreadable': 'sso.error.secretUnreadable',
  'oidc_provider.not_found': 'sso.error.gone',
  'problem.bad_request': 'sso.error.invalid',
  'permission.denied': 'sso.error.permission',
  'problem.unreachable': 'sso.error.offline',
};

async function copyRedirect() {
  if (!list.value) return;
  try {
    await navigator.clipboard.writeText(list.value.redirect_uri);
    announce(t('sso.redirect.copied'));
  } catch {
    announce(t('sso.redirect.notCopied'));
  }
}

// Adding or changing a provider.
interface Draft {
  /** Undefined when adding. */
  provider?: SsoProvider;
  name: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
  publicClient: boolean;
}
const draft = ref<Draft>();
const errors = ref<{ name?: string; issuer?: string; clientId?: string }>({});
const editing = computed({
  get: () => draft.value !== undefined,
  set: (open) => {
    if (!open) draft.value = undefined;
  },
});
/** Whether an empty secret field keeps the stored secret: only while the issuer is unchanged. */
const keepsSecret = computed(
  () =>
    !!draft.value?.provider?.has_client_secret &&
    draft.value.issuer.trim() === draft.value.provider.issuer,
);

function add() {
  errors.value = {};
  problem.value = undefined;
  draft.value = {
    name: '',
    issuer: 'https://',
    clientId: '',
    clientSecret: '',
    publicClient: false,
  };
}

function edit(provider: SsoProvider) {
  errors.value = {};
  problem.value = undefined;
  draft.value = {
    provider,
    name: provider.name,
    issuer: provider.issuer,
    clientId: provider.client_id,
    clientSecret: '',
    publicClient: !provider.has_client_secret,
  };
}

async function save() {
  const current = draft.value;
  if (!current || busy.value) return;
  problem.value = undefined;
  const name = current.name.trim();
  const issuer = current.issuer.trim();
  const clientId = current.clientId.trim();
  errors.value = {
    name: name ? undefined : t('sso.form.nameMissing'),
    issuer: /^https?:\/\/[^\s/?#]+[^\s?#]*$/.test(issuer) ? undefined : t('sso.form.issuerInvalid'),
    clientId: clientId ? undefined : t('sso.form.clientIdMissing'),
  };
  if (Object.values(errors.value).some(Boolean)) return;
  const input: SsoProviderInput = { name, issuer, client_id: clientId };
  if (current.publicClient) input.client_secret = null;
  else if (current.clientSecret) input.client_secret = current.clientSecret;
  else if (!current.provider) input.client_secret = null;
  busy.value = true;
  const answer = current.provider
    ? await updateSsoProvider(current.provider.id, input)
    : await addSsoProvider(input);
  busy.value = false;
  if (answer.kind === 'problem') {
    problem.value = t(REASONS[answer.reasonKey] ?? 'sso.error.failed');
    return;
  }
  draft.value = undefined;
  const saved = answer.value;
  const others = list.value!.providers.filter((p) => p.id !== saved.id);
  list.value = {
    ...list.value!,
    providers: [...others, saved].sort((a, b) => a.name.localeCompare(b.name)),
  };
  announce(t(current.provider ? 'sso.saved' : 'sso.added', { name: saved.name }));
  await focusProvider(saved.id);
}

const headings = ref<Record<string, HTMLElement>>({});
const listHeading = ref<HTMLElement>();
async function focusProvider(providerId: string) {
  await nextTick();
  (headings.value[providerId] ?? listHeading.value)?.focus();
}

// Removing, after a confirmation.
const removing = ref<SsoProvider>();
const confirmingRemove = computed({
  get: () => removing.value !== undefined,
  set: (open) => {
    if (!open) removing.value = undefined;
  },
});

async function remove() {
  const provider = removing.value;
  if (!provider || busy.value) return;
  problem.value = undefined;
  busy.value = true;
  const answer = await removeSsoProvider(provider.id);
  busy.value = false;
  removing.value = undefined;
  if (answer.kind === 'problem') {
    problem.value = t(REASONS[answer.reasonKey] ?? 'sso.error.failed');
    return;
  }
  list.value = {
    ...list.value!,
    providers: list.value!.providers.filter((p) => p.id !== provider.id),
  };
  delete headings.value[provider.id];
  announce(t('sso.removed', { name: provider.name }));
  await nextTick();
  listHeading.value?.focus();
}
</script>

<template>
  <SettingsLayout :show-nav="Boolean(account)">
    <h1 tabindex="-1">{{ t('sso.heading') }}</h1>
    <p class="intro">{{ t('sso.intro') }}</p>

    <p v-if="!account" class="hint">{{ t('sso.noServer') }}</p>
    <p v-else-if="loadProblem === 'forbidden'" class="hint">{{ t('sso.forbidden') }}</p>
    <p v-else-if="loadProblem" class="problem">{{ t('sso.loadFailed') }}</p>
    <template v-else-if="list">
      <p v-if="problem && !editing && !confirmingRemove" class="problem" role="alert">
        {{ problem }}
      </p>

      <section :aria-labelledby="`${id}-redirect`">
        <h2 :id="`${id}-redirect`">{{ t('sso.redirect.heading') }}</h2>
        <p class="hint">{{ t('sso.redirect.hint') }}</p>
        <div class="redirect">
          <code translate="no">{{ list.redirect_uri }}</code>
          <MbButton
            variant="secondary"
            size="sm"
            :aria-label="t('sso.redirect.copyLabel')"
            @click="copyRedirect"
            >{{ t('sso.redirect.copy') }}</MbButton
          >
        </div>
      </section>

      <section :aria-labelledby="`${id}-own`">
        <h2 :id="`${id}-own`" ref="listHeading" tabindex="-1">{{ t('sso.own.heading') }}</h2>
        <p v-if="workspaceProviders.length === 0">{{ t('sso.own.none') }}</p>
        <ul v-else class="providers">
          <li v-for="provider in workspaceProviders" :key="provider.id">
            <article :aria-labelledby="`${id}-${provider.id}`">
              <h3
                :id="`${id}-${provider.id}`"
                :ref="(el) => el && (headings[provider.id] = el as HTMLElement)"
                tabindex="-1"
                translate="no"
              >
                {{ provider.name }}
              </h3>
              <dl class="facts">
                <div>
                  <dt>{{ t('sso.form.issuer') }}</dt>
                  <dd translate="no">{{ provider.issuer }}</dd>
                </div>
                <div>
                  <dt>{{ t('sso.form.clientId') }}</dt>
                  <dd translate="no">{{ provider.client_id }}</dd>
                </div>
                <div>
                  <dt>{{ t('sso.form.clientSecret') }}</dt>
                  <dd>
                    {{ t(provider.has_client_secret ? 'sso.secret.stored' : 'sso.secret.none') }}
                  </dd>
                </div>
              </dl>
              <p class="hint">{{ t('sso.updated', { date: date(provider.updated_at) }) }}</p>
              <div class="buttons">
                <MbButton
                  variant="secondary"
                  size="sm"
                  :aria-label="t('sso.changeLabel', { name: provider.name })"
                  @click="edit(provider)"
                  >{{ t('sso.change') }}</MbButton
                >
                <MbButton
                  variant="secondary"
                  size="sm"
                  :aria-label="t('sso.removeLabel', { name: provider.name })"
                  @click="removing = provider"
                  >{{ t('sso.remove') }}</MbButton
                >
              </div>
            </article>
          </li>
        </ul>
        <MbButton variant="secondary" size="sm" @click="add">{{ t('sso.add') }}</MbButton>
      </section>

      <section v-if="serverProviders.length" :aria-labelledby="`${id}-server`">
        <h2 :id="`${id}-server`">{{ t('sso.server.heading') }}</h2>
        <p class="hint">{{ t('sso.server.hint') }}</p>
        <ul class="plain">
          <li v-for="provider in serverProviders" :key="provider.id">
            <span translate="no">{{ provider.name }}</span>
            <span class="issuer" translate="no">{{ provider.issuer }}</span>
          </li>
        </ul>
      </section>

      <MbDialog
        v-model:open="editing"
        :title="t(draft?.provider ? 'sso.form.changeTitle' : 'sso.form.addTitle')"
        :description="t('sso.form.body')"
        :close-label="t('sso.close')"
      >
        <form v-if="draft" :id="`${id}-form`" class="form" novalidate @submit.prevent="save">
          <!-- Shown in the dialog, because a modal dialog hides the page behind it. -->
          <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
          <MbTextField
            v-model="draft.name"
            :label="t('sso.form.name')"
            :description="t('sso.form.nameHint')"
            :error="errors.name"
            autocomplete="off"
            required
            autocapitalize="sentences"
            enterkeyhint="done"
          />
          <MbTextField
            v-model="draft.issuer"
            type="url"
            :label="t('sso.form.issuer')"
            :description="t('sso.form.issuerHint')"
            :error="errors.issuer"
            autocomplete="off"
            required
            autocapitalize="off"
            enterkeyhint="done"
          />
          <MbTextField
            v-model="draft.clientId"
            :label="t('sso.form.clientId')"
            :error="errors.clientId"
            autocomplete="off"
            required
            autocapitalize="off"
            enterkeyhint="done"
          />
          <label class="choice">
            <input v-model="draft.publicClient" type="checkbox" />
            <span>{{ t('sso.form.publicClient') }}</span>
          </label>
          <MbTextField
            v-if="!draft.publicClient"
            v-model="draft.clientSecret"
            type="password"
            :label="t('sso.form.clientSecret')"
            :description="
              t(
                keepsSecret
                  ? 'sso.form.secretKeep'
                  : draft.provider?.has_client_secret
                    ? 'sso.form.secretIssuerChanged'
                    : 'sso.form.secretHint',
              )
            "
            autocomplete="off"
            autocapitalize="off"
            enterkeyhint="done"
          />
        </form>
        <template #actions>
          <MbButton variant="secondary" @click="draft = undefined">{{ t('sso.cancel') }}</MbButton>
          <MbButton type="submit" :form="`${id}-form`" :busy="busy">{{
            t(busy ? 'sso.form.checking' : 'sso.form.save')
          }}</MbButton>
        </template>
      </MbDialog>

      <MbDialog
        v-model:open="confirmingRemove"
        :title="t('sso.removeTitle', { name: removing?.name ?? '' })"
        :description="t('sso.removeBody')"
        :close-label="t('sso.close')"
      >
        <template #actions>
          <MbButton variant="secondary" autofocus @click="removing = undefined">{{
            t('sso.cancel')
          }}</MbButton>
          <MbButton variant="danger" :busy="busy" @click="remove">{{ t('sso.remove') }}</MbButton>
        </template>
      </MbDialog>
    </template>
  </SettingsLayout>
</template>

<style scoped>
.intro {
  max-inline-size: 44rem;
  margin-block: 0 var(--mb-space-6);
  color: var(--mb-color-text-muted);
}

section {
  max-inline-size: 48rem;
}

section + section {
  margin-block-start: var(--mb-space-8);
}

h2 {
  margin-block: 0 var(--mb-space-2);
  padding-block-end: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-hairline);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 650;
}

h3 {
  margin-block: 0 var(--mb-space-2);
  font-size: var(--mb-font-size-md);
}

.hint {
  margin-block: var(--mb-space-1) var(--mb-space-3);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.redirect {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
}

code {
  overflow-wrap: anywhere;
  padding: var(--mb-space-1) var(--mb-space-2);
  border-radius: var(--mb-radius-sm);
  background: var(--mb-color-sunken);
  font-size: var(--mb-font-size-sm);
}

.providers,
.plain {
  margin: 0 0 var(--mb-space-4);
  padding: 0;
  list-style: none;
}

.providers > li + li {
  margin-block-start: var(--mb-space-6);
}

.plain li {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-1) var(--mb-space-3);
  padding-block: var(--mb-space-2);
}

.plain li + li {
  border-block-start: 1px solid var(--mb-color-hairline);
}

.issuer {
  overflow-wrap: anywhere;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
  gap: var(--mb-space-3);
  margin: 0 0 var(--mb-space-2);
}

.facts dt {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 600;
}

.facts dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
}

.form {
  display: grid;
  gap: var(--mb-space-4);
}

.choice {
  display: flex;
  align-items: flex-start;
  gap: var(--mb-space-2);
}

.choice input {
  flex: none;
  inline-size: 1.125rem;
  block-size: 1.125rem;
  margin: 0.15rem 0 0;
  accent-color: var(--mb-color-accent);
}

.problem {
  max-inline-size: 44rem;
  margin-block: 0 var(--mb-space-4);
  padding-inline-start: var(--mb-space-3);
  border-inline-start: 3px solid var(--mb-color-danger);
}
</style>
