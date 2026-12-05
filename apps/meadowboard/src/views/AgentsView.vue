<script setup lang="ts">
import { announce, MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { computed, nextTick, onMounted, ref, useId } from 'vue';
import { useAccount } from '../connection/account.ts';
import {
  AUTONOMY,
  createAgent,
  createCredentials,
  DEFAULT_SCOPES,
  listAgents,
  SCOPES,
  setAgentEnabled,
  tokenEndpoint,
  type Agent,
  type Autonomy,
  type Credentials,
  type Scope,
} from '../connection/agents.ts';
import { listMembers, type Member } from '../connection/members.ts';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';

const { t, list, locale } = useI18n();
const id = useId();
const account = useAccount();
usePageTitle(() => t('agents.heading'));

const agents = ref<Agent[] | undefined>();
const members = ref<Member[]>([]);
const loadFailed = ref(false);
const problem = ref<string>();
const busy = ref<string>();

const me = computed(() => members.value.find((m) => m.actor.id === account?.account.actorId));
/** Owners and admins manage every agent, may grant `auto` and `confidential:read`. */
const isAdmin = computed(() => me.value?.role === 'owner' || me.value?.role === 'admin');
/** Guests can't register agents. */
const canRegister = computed(() => me.value !== undefined && me.value.role !== 'guest');
const canManage = (agent: Agent) =>
  isAdmin.value || agent.details.owner_actor_id === account?.account.actorId;

const ownerName = (actorId: string) =>
  members.value.find((m) => m.actor.id === actorId)?.actor.display_name;

const sortedAgents = computed(() => {
  const collator = new Intl.Collator(locale.value);
  return (agents.value ?? []).toSorted((a, b) =>
    collator.compare(a.actor.display_name, b.actor.display_name),
  );
});

async function load() {
  const [a, m] = await Promise.all([listAgents(), listMembers()]);
  loadFailed.value = !Array.isArray(a) || !Array.isArray(m);
  agents.value = Array.isArray(a) ? a : [];
  members.value = Array.isArray(m) ? m : [];
}
onMounted(() => {
  if (account) void load();
});

const scopeLabel = (scope: string) => t(`authorize.scope.${scope.replace(':', '.')}`);
const scopesText = (scopes: readonly string[]) =>
  scopes.length === 0 ? t('agents.scopes.none') : list(scopes.map(scopeLabel));

/** Messages for the reasons the server can give; anything else is a generic failure. */
const REASONS: Record<string, string> = {
  'agent.grant_not_allowed': 'agents.error.grantNotAllowed',
  'agent.not_allowed': 'agents.error.notAllowed',
  'agent.not_found': 'agents.error.gone',
  'agent.owner_not_human': 'agents.error.notAllowed',
  'permission.denied': 'agents.error.notAllowed',
  'mutation.args_invalid': 'agents.error.invalid',
  'problem.unreachable': 'agents.error.unreachable',
};

function fail(reasonKey: string) {
  problem.value = t(REASONS[reasonKey] ?? 'agents.error.failed');
}

// Registering.
const name = ref('');
const description = ref('');
const autonomy = ref<Autonomy>('propose');
const scopes = ref<Scope[]>([...DEFAULT_SCOPES]);
const nameError = ref<string>();
const registering = ref(false);
const autonomyChoices = computed(() => AUTONOMY.filter((a) => a !== 'auto' || isAdmin.value));
const scopeChoices = computed(() =>
  SCOPES.filter((s) => s !== 'confidential:read' || isAdmin.value),
);

async function register() {
  if (registering.value) return;
  problem.value = undefined;
  const displayName = name.value.trim();
  nameError.value =
    displayName.length === 0
      ? t('agents.register.nameMissing')
      : displayName.length > 100
        ? t('agents.register.nameTooLong')
        : undefined;
  if (nameError.value) return;
  registering.value = true;
  const result = await createAgent({
    displayName,
    description: description.value.trim(),
    autonomy: autonomy.value,
    scopes: SCOPES.filter((s) => scopes.value.includes(s)),
  });
  if (result.kind === 'rejected') {
    registering.value = false;
    fail(result.reasonKey);
    return;
  }
  // The agent needs credentials to sign in; create them straight away.
  const credentials = await createCredentials(result.agentId, false);
  registering.value = false;
  name.value = '';
  description.value = '';
  announce(t('agents.register.done', { name: displayName }));
  await load();
  if (credentials && credentials !== 'forbidden') {
    shown.value = { name: displayName, credentials };
  } else {
    problem.value = t('agents.credentials.failed');
  }
}

// Credentials, shown once.
const shown = ref<{ name: string; credentials: Credentials }>();
const showing = computed({
  get: () => shown.value !== undefined,
  set: (open) => {
    if (!open) shown.value = undefined;
  },
});

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    announce(t('agents.credentials.copied', { what }));
  } catch {
    announce(t('agents.credentials.notCopied'));
  }
}

// Replacing credentials, after a confirmation when the agent already has some.
const replacing = ref<Agent>();
const revokeTokens = ref(false);
const confirmingReplace = computed({
  get: () => replacing.value !== undefined,
  set: (open) => {
    if (!open) replacing.value = undefined;
  },
});

function askCredentials(agent: Agent) {
  if (agent.client_id === null) {
    void issue(agent, false);
    return;
  }
  revokeTokens.value = false;
  replacing.value = agent;
}

async function issue(agent: Agent, revoke: boolean) {
  if (busy.value) return;
  problem.value = undefined;
  busy.value = agent.actor.id;
  const credentials = await createCredentials(agent.actor.id, revoke);
  busy.value = undefined;
  replacing.value = undefined;
  if (!credentials || credentials === 'forbidden') {
    fail(credentials === 'forbidden' ? 'agent.not_allowed' : 'problem.unreachable');
    return;
  }
  agents.value = agents.value?.map((a) =>
    a.actor.id === agent.actor.id ? { ...a, client_id: credentials.client_id } : a,
  );
  shown.value = { name: agent.actor.display_name, credentials };
}

// Disabling, after a confirmation, and enabling.
const disabling = ref<Agent>();
const confirmingDisable = computed({
  get: () => disabling.value !== undefined,
  set: (open) => {
    if (!open) disabling.value = undefined;
  },
});
const agentsHeading = ref<HTMLElement>();

async function setEnabled(agent: Agent, enabled: boolean) {
  if (busy.value) return;
  problem.value = undefined;
  busy.value = agent.actor.id;
  const result = await setAgentEnabled(agent.actor.id, enabled);
  busy.value = undefined;
  disabling.value = undefined;
  if (result.kind === 'rejected') {
    fail(result.reasonKey);
    return;
  }
  agents.value = agents.value?.map((a) =>
    a.actor.id === agent.actor.id
      ? // Disabling revokes the credentials, and enabling doesn't bring them back.
        { ...a, status: enabled ? 'active' : 'disabled', client_id: enabled ? a.client_id : null }
      : a,
  );
  announce(t(enabled ? 'agents.enabled' : 'agents.disabled', { name: agent.actor.display_name }));
  // The button that was pressed is replaced by its opposite, so focus goes to the list.
  await nextTick();
  agentsHeading.value?.focus();
}
</script>

<template>
  <h1 tabindex="-1">{{ t('agents.heading') }}</h1>
  <p class="intro">{{ t('agents.intro') }}</p>

  <p v-if="!account" class="hint">{{ t('agents.noServer') }}</p>
  <template v-else>
    <p v-if="loadFailed" class="problem">{{ t('agents.loadFailed') }}</p>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

    <section v-if="canRegister" :aria-labelledby="`${id}-register`">
      <h2 :id="`${id}-register`">{{ t('agents.register') }}</h2>
      <form class="register" novalidate @submit.prevent="register">
        <MbTextField
          v-model="name"
          :label="t('agents.register.name')"
          :error="nameError"
          autocomplete="off"
          required
        />
        <MbTextField
          v-model="description"
          :label="t('agents.register.description')"
          :description="t('agents.register.descriptionHint')"
          autocomplete="off"
        />
        <fieldset>
          <legend>{{ t('agents.autonomy') }}</legend>
          <label v-for="choice in autonomyChoices" :key="choice" class="choice">
            <input
              v-model="autonomy"
              type="radio"
              :name="`${id}-autonomy`"
              :value="choice"
              :aria-describedby="`${id}-autonomy-${choice}`"
            />
            <span>
              <span class="choice-name">{{ t(`agents.autonomy.${choice}`) }}</span>
              <span :id="`${id}-autonomy-${choice}`" class="hint">{{
                t(`agents.autonomy.${choice}.hint`)
              }}</span>
            </span>
          </label>
        </fieldset>
        <fieldset>
          <legend>{{ t('agents.scopes') }}</legend>
          <p :id="`${id}-scopes-hint`" class="hint">{{ t('agents.scopes.hint') }}</p>
          <label v-for="scope in scopeChoices" :key="scope" class="choice">
            <input
              v-model="scopes"
              type="checkbox"
              :value="scope"
              :aria-describedby="`${id}-scopes-hint`"
            />
            <span class="choice-name">{{ scopeLabel(scope) }}</span>
          </label>
        </fieldset>
        <div>
          <MbButton type="submit" :busy="registering">{{ t('agents.register.submit') }}</MbButton>
        </div>
      </form>
    </section>

    <section v-if="agents" :aria-labelledby="`${id}-agents`">
      <h2 :id="`${id}-agents`" ref="agentsHeading" tabindex="-1">
        {{ t('agents.list', { count: agents.length }) }}
      </h2>
      <p v-if="agents.length === 0" class="hint">{{ t('agents.none') }}</p>
      <ul v-else class="rows" :aria-labelledby="`${id}-agents`">
        <li v-for="agent in sortedAgents" :key="agent.actor.id" class="row">
          <div class="row-text">
            <p class="row-title">
              <span translate="no">{{ agent.actor.display_name }}</span>{{ ' '
              }}<span v-if="agent.status === 'disabled'" class="badge">{{
                t('agents.status.disabled')
              }}</span>
            </p>
            <p v-if="agent.details.description" class="hint" translate="no">
              {{ agent.details.description }}
            </p>
            <p class="hint">
              {{
                t('agents.detail', {
                  owner: ownerName(agent.details.owner_actor_id) ?? t('agents.ownerUnknown'),
                  autonomy: t(`agents.autonomy.${agent.details.autonomy_level}`),
                })
              }}
            </p>
            <p class="hint">
              {{ t('agents.scopes.granted', { scopes: scopesText(agent.details.granted_scopes) }) }}
            </p>
            <p v-if="agent.status === 'active' && agent.client_id === null" class="hint">
              {{ t('agents.credentials.missing') }}
            </p>
          </div>
          <div v-if="canManage(agent)" class="row-actions">
            <template v-if="agent.status === 'active'">
              <MbButton
                variant="secondary"
                size="sm"
                :busy="busy === agent.actor.id"
                :aria-label="
                  t(
                    agent.client_id === null
                      ? 'agents.credentials.createLabel'
                      : 'agents.credentials.replaceLabel',
                    { name: agent.actor.display_name },
                  )
                "
                @click="askCredentials(agent)"
                >{{
                  t(
                    agent.client_id === null
                      ? 'agents.credentials.create'
                      : 'agents.credentials.replace',
                  )
                }}</MbButton
              >
              <MbButton
                variant="secondary"
                size="sm"
                :aria-label="t('agents.disableLabel', { name: agent.actor.display_name })"
                @click="disabling = agent"
                >{{ t('agents.disable') }}</MbButton
              >
            </template>
            <MbButton
              v-else
              variant="secondary"
              size="sm"
              :busy="busy === agent.actor.id"
              :aria-label="t('agents.enableLabel', { name: agent.actor.display_name })"
              @click="setEnabled(agent, true)"
              >{{ t('agents.enable') }}</MbButton
            >
          </div>
        </li>
      </ul>
    </section>

    <MbDialog
      v-model:open="showing"
      :title="t('agents.credentials.title', { name: shown?.name ?? '' })"
      :description="t('agents.credentials.body')"
      :close-label="t('agents.credentials.close')"
    >
      <dl v-if="shown" class="credentials">
        <div>
          <dt>{{ t('agents.credentials.clientId') }}</dt>
          <dd>
            <code translate="no">{{ shown.credentials.client_id }}</code>
            <MbButton
              variant="quiet"
              size="sm"
              :aria-label="t('agents.credentials.copyId')"
              @click="copy(shown.credentials.client_id, t('agents.credentials.clientId'))"
              >{{ t('agents.credentials.copy') }}</MbButton
            >
          </dd>
        </div>
        <div>
          <dt>{{ t('agents.credentials.secret') }}</dt>
          <dd>
            <code translate="no">{{ shown.credentials.client_secret }}</code>
            <MbButton
              variant="quiet"
              size="sm"
              :aria-label="t('agents.credentials.copySecret')"
              @click="copy(shown.credentials.client_secret, t('agents.credentials.secret'))"
              >{{ t('agents.credentials.copy') }}</MbButton
            >
          </dd>
        </div>
        <div>
          <dt>{{ t('agents.credentials.endpoint') }}</dt>
          <dd>
            <code translate="no">{{ tokenEndpoint() }}</code>
          </dd>
        </div>
      </dl>
      <template #actions>
        <MbButton variant="primary" autofocus @click="shown = undefined">{{
          t('agents.credentials.done')
        }}</MbButton>
      </template>
    </MbDialog>

    <MbDialog
      v-model:open="confirmingReplace"
      :title="t('agents.replaceTitle', { name: replacing?.actor.display_name ?? '' })"
      :description="t('agents.replaceBody')"
      :close-label="t('agents.dialogClose')"
    >
      <label class="choice">
        <input v-model="revokeTokens" type="checkbox" />
        <span class="choice-name">{{ t('agents.replaceRevoke') }}</span>
      </label>
      <template #actions>
        <MbButton variant="secondary" autofocus @click="replacing = undefined">{{
          t('agents.cancel')
        }}</MbButton>
        <MbButton
          variant="primary"
          :busy="busy !== undefined"
          @click="replacing && issue(replacing, revokeTokens)"
          >{{ t('agents.replaceConfirm') }}</MbButton
        >
      </template>
    </MbDialog>

    <MbDialog
      v-model:open="confirmingDisable"
      :title="t('agents.disableTitle', { name: disabling?.actor.display_name ?? '' })"
      :description="t('agents.disableBody')"
      :close-label="t('agents.dialogClose')"
    >
      <template #actions>
        <MbButton variant="secondary" autofocus @click="disabling = undefined">{{
          t('agents.cancel')
        }}</MbButton>
        <MbButton
          variant="danger"
          :busy="busy !== undefined"
          @click="disabling && setEnabled(disabling, false)"
          >{{ t('agents.disableConfirm') }}</MbButton
        >
      </template>
    </MbDialog>
  </template>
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

.hint {
  display: block;
  margin-block: var(--mb-space-1) 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  overflow-wrap: anywhere;
}

.register {
  display: grid;
  gap: var(--mb-space-4);
  margin-block-start: var(--mb-space-3);
}

fieldset {
  margin: 0;
  padding: 0;
  border: 0;
}

legend {
  padding: 0;
  font-weight: 600;
}

.choice {
  display: flex;
  align-items: flex-start;
  gap: var(--mb-space-2);
  min-block-size: 1.5rem;
  margin-block-start: var(--mb-space-2);
}

.choice input {
  flex: none;
  inline-size: 1.125rem;
  block-size: 1.125rem;
  margin: 0.15rem 0 0;
  accent-color: var(--mb-color-accent);
}

.choice-name {
  font-weight: 500;
}

.rows {
  margin: 0;
  padding: 0;
  list-style: none;
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-4);
  padding-block: var(--mb-space-3);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.row-text {
  flex: 1 1 16rem;
  min-inline-size: 0;
}

.row-text p {
  margin-block: 0;
}

.row-title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
  font-weight: 600;
  overflow-wrap: anywhere;
}

.row-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
}

.badge {
  padding: 0 var(--mb-space-2);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-pill);
  font-size: var(--mb-font-size-xs);
  font-weight: 500;
}

.credentials {
  display: grid;
  gap: var(--mb-space-3);
  margin: 0;
}

.credentials dt {
  font-weight: 600;
}

.credentials dd {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
  margin: 0;
}

.credentials code {
  padding: var(--mb-space-1) var(--mb-space-2);
  border-radius: var(--mb-radius-sm);
  background: var(--mb-color-sunken);
  font-size: var(--mb-font-size-sm);
  overflow-wrap: anywhere;
  user-select: all;
}

.problem {
  max-inline-size: 44rem;
  margin-block: 0 var(--mb-space-4);
  padding-inline-start: var(--mb-space-3);
  border-inline-start: 3px solid var(--mb-color-danger);
}

@media (forced-colors: active) {
  .badge {
    border-color: CanvasText;
  }
}
</style>
