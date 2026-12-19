<script setup lang="ts">
import { announce, MbButton, MbTextField } from '@meadowboard/ui';
import { computed, onMounted, ref, useId } from 'vue';
import { useRoute } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import {
  decide,
  loadRequest,
  ownAgents,
  type ActAs,
  type OAuthRequest,
  type OwnAgent,
} from '../connection/oauth.ts';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';

const { t, d, locale } = useI18n();
const id = useId();
const route = useRoute();
const account = useAccount();
usePageTitle(() => t('authorize.title'));

type State =
  | { kind: 'loading' }
  | { kind: 'gone' }
  | { kind: 'failed' }
  | { kind: 'ready'; request: OAuthRequest }
  | { kind: 'leaving' };
const state = ref<State>({ kind: 'loading' });
const agents = ref<OwnAgent[]>([]);

const scopes = ref<string[]>([]);
/** `new` creates an agent; otherwise the id of an existing agent. */
const actAs = ref('new');
const agentName = ref('');
const showErrors = ref(false);
const deciding = ref<'approve' | 'deny' | undefined>();
const problem = ref<string | undefined>();

const requestId = computed(() =>
  typeof route.query.request === 'string' ? route.query.request : '',
);
const request = computed(() => (state.value.kind === 'ready' ? state.value.request : undefined));
const isApp = computed(() => request.value?.client.kind === 'app');

onMounted(async () => {
  if (!requestId.value || !account) {
    state.value = { kind: 'gone' };
    return;
  }
  const result = await loadRequest(requestId.value);
  if (result.kind !== 'ok') {
    state.value = result;
    return;
  }
  scopes.value = [...result.request.scopes];
  agentName.value = result.request.client.name.slice(0, 100);
  if (result.request.client.kind !== 'app')
    agents.value = await ownAgents(account.account.actorId, locale.value);
  state.value = { kind: 'ready', request: result.request };
});

const scopeError = computed(() =>
  showErrors.value && scopes.value.length === 0 ? t('authorize.scopes.none') : undefined,
);
const nameError = computed(() =>
  showErrors.value && actAs.value === 'new' && !agentName.value.trim()
    ? t('authorize.agent.nameMissing')
    : undefined,
);

/** Reason keys the server can answer with, and the message each gets here. */
const PROBLEM_MESSAGES: Record<string, string> = {
  'oauth.request_not_found': 'authorize.error.gone',
  'oauth.scopes_invalid': 'authorize.error.scopes',
  'oauth.agent_invalid': 'authorize.error.agent',
  'permission.denied': 'authorize.error.permission',
};

function leave(url: string) {
  state.value = { kind: 'leaving' };
  location.assign(url);
}

async function submit(approve: boolean) {
  const current = request.value;
  if (!current || deciding.value) return;
  problem.value = undefined;
  if (approve) {
    showErrors.value = true;
    if (scopeError.value || nameError.value) {
      announce(scopeError.value ?? nameError.value ?? '', { politeness: 'assertive' });
      return;
    }
  }
  let target: ActAs = null;
  if (!isApp.value)
    target =
      actAs.value === 'new' ? { newAgent: agentName.value.trim() } : { agentId: actAs.value };
  deciding.value = approve ? 'approve' : 'deny';
  const result = await decide(
    current.id,
    approve ? { approve: true, scopes: scopes.value, actAs: target } : { approve: false },
  );
  deciding.value = undefined;
  if (result.kind === 'redirect') {
    leave(result.url);
    return;
  }
  const key =
    (result.kind === 'problem' && PROBLEM_MESSAGES[result.reasonKey]) || 'authorize.error.failed';
  if (key === 'authorize.error.gone') {
    state.value = { kind: 'gone' };
    return;
  }
  // The message has role="alert", so it is announced when it appears.
  problem.value = t(key);
}
</script>

<template>
  <div class="authorize">
    <template v-if="state.kind === 'ready' && request">
      <h1 tabindex="-1">
        {{ t('authorize.heading', { client: request.client.name }) }}
      </h1>
      <div class="client">
        <img
          v-if="request.client.logo_uri"
          class="logo"
          :src="request.client.logo_uri"
          alt=""
          width="48"
          height="48"
          referrerpolicy="no-referrer"
        />
        <div>
          <p class="client-name" translate="no">{{ request.client.name }}</p>
          <p v-if="request.client.client_host" class="hint">
            {{
              t(isApp ? 'authorize.client.app' : 'authorize.client.host', {
                host: request.client.client_host,
              })
            }}
          </p>
          <p v-else class="hint">{{ t('authorize.client.unverified') }}</p>
        </div>
      </div>
      <p class="intro">
        {{ t(isApp ? 'authorize.intro.app' : 'authorize.intro.agent') }}
      </p>

      <form novalidate @submit.prevent="submit(true)">
        <fieldset class="setting" :aria-describedby="scopeError ? `${id}-scope-error` : undefined">
          <legend>{{ t('authorize.scopes') }}</legend>
          <p class="hint">{{ t('authorize.scopes.hint') }}</p>
          <ul class="scopes">
            <li v-for="scope in request.scopes" :key="scope">
              <label class="check">
                <input v-model="scopes" type="checkbox" :value="scope" />
                <span>
                  <span class="scope-name">{{
                    t(`authorize.scope.${scope.replace(':', '.')}`)
                  }}</span>
                  <code class="scope-id" translate="no">{{ scope }}</code>
                </span>
              </label>
            </li>
          </ul>
          <p v-if="scopeError" :id="`${id}-scope-error`" class="field-error">{{ scopeError }}</p>
        </fieldset>

        <fieldset v-if="!isApp" class="setting">
          <legend>{{ t('authorize.agent') }}</legend>
          <p class="hint">{{ t('authorize.agent.hint') }}</p>
          <ul class="choices">
            <li>
              <label class="check">
                <input v-model="actAs" type="radio" :name="`${id}-agent`" value="new" />
                <span>{{ t('authorize.agent.new') }}</span>
              </label>
            </li>
            <li v-for="agent in agents" :key="agent.id">
              <label class="check">
                <input v-model="actAs" type="radio" :name="`${id}-agent`" :value="agent.id" />
                <span translate="no">{{ agent.display_name }}</span>
              </label>
            </li>
          </ul>
          <MbTextField
            v-if="actAs === 'new'"
            v-model="agentName"
            class="agent-name"
            :label="t('authorize.agent.name')"
            :error="nameError"
            maxlength="100"
            autocomplete="off"
            required
            autocapitalize="sentences"
            enterkeyhint="done"
          />
        </fieldset>

        <p class="hint">
          {{
            t('authorize.redirect', {
              host: request.redirect_host,
              time: d(new Date(request.expires_at), { timeStyle: 'short' }),
            })
          }}
        </p>
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
        <div class="actions">
          <MbButton type="submit" :busy="deciding === 'approve'">{{
            t('authorize.approve')
          }}</MbButton>
          <MbButton variant="secondary" :busy="deciding === 'deny'" @click="submit(false)">{{
            t('authorize.deny')
          }}</MbButton>
        </div>
      </form>
    </template>

    <template v-else-if="state.kind === 'gone'">
      <h1 tabindex="-1">{{ t('authorize.gone.heading') }}</h1>
      <p class="intro">{{ t('authorize.gone.body') }}</p>
    </template>

    <template v-else-if="state.kind === 'failed'">
      <h1 tabindex="-1">{{ t('authorize.title') }}</h1>
      <p class="problem" role="alert">{{ t('authorize.error.load') }}</p>
    </template>

    <template v-else>
      <h1 tabindex="-1">{{ t('authorize.title') }}</h1>
      <p class="intro" role="status">
        {{ t(state.kind === 'leaving' ? 'authorize.leaving' : 'authorize.loading') }}
      </p>
    </template>
  </div>
</template>

<style scoped>
.authorize {
  max-inline-size: 36rem;
}

h1 {
  overflow-wrap: anywhere;
}

.client {
  display: flex;
  align-items: center;
  gap: var(--mb-space-3);
  margin-block: var(--mb-space-4);
  padding: var(--mb-space-3) var(--mb-space-4);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-lg);
  background-color: var(--mb-color-raised);
}

.logo {
  flex: none;
  border-radius: var(--mb-radius-md);
  object-fit: contain;
}

.client p {
  margin: 0;
  overflow-wrap: anywhere;
}

.client-name {
  font-weight: 650;
}

.intro {
  margin-block: 0 var(--mb-space-4);
  color: var(--mb-color-text-muted);
}

.setting {
  margin: 0 0 var(--mb-space-4);
  padding: var(--mb-space-4) 0 0;
  border: 0;
  border-block-start: 1px solid var(--mb-color-hairline);
  min-inline-size: 0;
}

legend {
  padding: 0;
  font-weight: 600;
}

.hint {
  margin-block: var(--mb-space-1) 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  overflow-wrap: anywhere;
}

.scopes,
.choices {
  margin: var(--mb-space-3) 0 0;
  padding: 0;
  list-style: none;
}

.check {
  display: flex;
  align-items: flex-start;
  gap: var(--mb-space-2);
  /* A 44px target, without loose rows. */
  min-block-size: 2.75rem;
  padding-block: var(--mb-space-1);
  cursor: pointer;
}

.check input {
  flex: none;
  inline-size: 1.125rem;
  block-size: 1.125rem;
  margin: 0.125rem 0 0;
  accent-color: var(--mb-color-accent);
}

.scope-name {
  display: block;
}

.scope-id {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
}

.agent-name {
  margin-block-start: var(--mb-space-2);
}

.field-error,
.problem {
  margin-block: var(--mb-space-2) 0;
  padding-inline-start: var(--mb-space-3);
  border-inline-start: 3px solid var(--mb-color-danger);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-3);
  margin-block-start: var(--mb-space-5);
}
</style>
