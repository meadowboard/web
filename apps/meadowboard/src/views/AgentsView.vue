<script setup lang="ts">
import { announce, MbButton, MbDialog } from '@meadowboard/ui';
import { computed, nextTick, onMounted, ref, useId } from 'vue';
import { RouterLink } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import {
  getAgentStats,
  createAgent,
  createCredentials,
  DEFAULT_SCOPES,
  listAgents,
  MCP_PROMPTS,
  mcpEndpoint,
  setAgentEnabled,
  setAgentPaused,
  tokenEndpoint,
  updateAgent,
  type Agent,
  type AgentStats,
  type Credentials,
} from '../connection/agents.ts';
import { listMembers, type Member } from '../connection/members.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { usePageTitle } from '../page-title.ts';
import EmptyState from './EmptyState.vue';
import { useInbox } from './inbox.ts';
import SettingsLayout from './SettingsLayout.vue';
import AgentFields, { type AgentDraft } from './AgentFields.vue';

const { t, list, locale } = useI18n();
const id = useId();
const account = useAccount();
usePageTitle(() => t('agents.heading'));

/** How many proposals from each agent wait for review, linking to the queue filtered to it. */
const { proposals } = useInbox();
const waitingByAgent = computed(() => {
  const counts = new Map<string, number>();
  for (const proposal of proposals.value)
    counts.set(proposal.proposer_actor_id, (counts.get(proposal.proposer_actor_id) ?? 0) + 1);
  return counts;
});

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
  void loadStats();
}

// What each agent did in the last 30 days, loaded after the list so it never holds it up.
const stats = ref(new Map<string, AgentStats>());
async function loadStats() {
  const found = await Promise.all(
    (agents.value ?? []).map(
      async (agent) => [agent.actor.id, await getAgentStats(agent.actor.id)] as const,
    ),
  );
  stats.value = new Map(
    found.flatMap(([agentId, value]) => (value ? [[agentId, value] as const] : [])),
  );
}

function activityText(value: AgentStats): string {
  const p = value.proposals;
  return t('agents.stats.activity', {
    proposals: p.open + p.approved + p.rejected + p.conflict + p.superseded,
    applied: value.mutations_applied,
  });
}

/** "5 hours", "2 days": the median review time in the largest unit that fits. */
function durationText(seconds: number): string {
  const [unit, size] =
    seconds < 3600
      ? (['minute', 60] as const)
      : seconds < 172_800
        ? (['hour', 3600] as const)
        : (['day', 86_400] as const);
  return new Intl.NumberFormat(formattingLocale(locale.value), {
    style: 'unit',
    unit,
    unitDisplay: 'long',
    maximumFractionDigits: 0,
  }).format(Math.max(1, Math.round(seconds / size)));
}

function reviewText(value: AgentStats): string | undefined {
  if (value.approval_rate === null) return undefined;
  const rate = new Intl.NumberFormat(formattingLocale(locale.value), { style: 'percent' }).format(
    value.approval_rate,
  );
  return value.median_review_seconds === null
    ? t('agents.stats.approved', { rate })
    : t('agents.stats.review', { rate, duration: durationText(value.median_review_seconds) });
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

/** The reason a name can't be used, if any. */
function nameProblem(displayName: string): string | undefined {
  if (displayName.length === 0) return t('agents.register.nameMissing');
  if (displayName.length > 100) return t('agents.register.nameTooLong');
  return undefined;
}

// Registering.
const blankDraft = (): AgentDraft => ({
  name: '',
  description: '',
  autonomy: 'propose',
  scopes: [...DEFAULT_SCOPES],
});
const draft = ref<AgentDraft>(blankDraft());
const nameError = ref<string>();
const registering = ref(false);

async function register() {
  if (registering.value) return;
  problem.value = undefined;
  const displayName = draft.value.name.trim();
  nameError.value = nameProblem(displayName);
  if (nameError.value) return;
  registering.value = true;
  const result = await createAgent({
    displayName,
    description: draft.value.description.trim(),
    autonomy: draft.value.autonomy,
    scopes: draft.value.scopes,
  });
  if (result.kind === 'rejected') {
    registering.value = false;
    fail(result.reasonKey);
    return;
  }
  // The agent needs credentials to sign in; create them straight away.
  const credentials = await createCredentials(result.agentId, false);
  registering.value = false;
  draft.value = blankDraft();
  announce(t('agents.register.done', { name: displayName }));
  await load();
  if (credentials && credentials !== 'forbidden') {
    shown.value = { name: displayName, credentials };
  } else {
    problem.value = t('agents.credentials.failed');
  }
}

// Editing.
const editing = ref<Agent>();
const editDraft = ref<AgentDraft>(blankDraft());
const editNameError = ref<string>();
const confirmingEdit = computed({
  get: () => editing.value !== undefined,
  set: (open) => {
    if (!open) editing.value = undefined;
  },
});

function startEdit(agent: Agent) {
  editNameError.value = undefined;
  editDraft.value = {
    name: agent.actor.display_name,
    description: agent.details.description ?? '',
    autonomy: agent.details.autonomy_level,
    scopes: [...agent.details.granted_scopes],
  };
  editing.value = agent;
}

async function save() {
  const agent = editing.value;
  if (!agent || busy.value) return;
  problem.value = undefined;
  const next = editDraft.value;
  const displayName = next.name.trim();
  editNameError.value = nameProblem(displayName);
  if (editNameError.value) return;
  const fields: Record<string, unknown> = {};
  if (displayName !== agent.actor.display_name) fields.display_name = displayName;
  if (next.description.trim() !== (agent.details.description ?? ''))
    fields.description = next.description.trim();
  if (next.autonomy !== agent.details.autonomy_level) fields.autonomy_level = next.autonomy;
  if (next.scopes.join() !== agent.details.granted_scopes.join())
    fields.granted_scopes = next.scopes;
  if (Object.keys(fields).length === 0) {
    editing.value = undefined;
    return;
  }
  busy.value = agent.actor.id;
  const result = await updateAgent(agent.actor.id, fields);
  busy.value = undefined;
  editing.value = undefined;
  if (result.kind === 'rejected') {
    fail(result.reasonKey);
    return;
  }
  agents.value = agents.value?.map((a) =>
    a.actor.id === agent.actor.id
      ? {
          ...a,
          actor: { ...a.actor, display_name: displayName },
          details: {
            ...a.details,
            description: next.description.trim() || null,
            autonomy_level: next.autonomy,
            granted_scopes: next.scopes,
          },
        }
      : a,
  );
  announce(t('agents.edit.done', { name: displayName }));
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

// Pausing is the quick, reversible stop: no confirmation, and focus stays on the button that
// now undoes it.
async function setPaused(agent: Agent, paused: boolean) {
  if (busy.value) return;
  problem.value = undefined;
  busy.value = agent.actor.id;
  const result = await setAgentPaused(agent.actor.id, paused);
  busy.value = undefined;
  if (result.kind === 'rejected') {
    fail(result.reasonKey);
    return;
  }
  agents.value = agents.value?.map((a) =>
    a.actor.id === agent.actor.id
      ? { ...a, paused_at: paused ? new Date().toISOString() : null }
      : a,
  );
  announce(t(paused ? 'agents.paused' : 'agents.resumed', { name: agent.actor.display_name }));
  await nextTick();
  document.querySelector<HTMLElement>(`[data-pause-agent="${agent.actor.id}"]`)?.focus();
}
</script>

<template>
  <SettingsLayout :show-nav="Boolean(account)">
    <h1 tabindex="-1">{{ t('agents.heading') }}</h1>
    <p class="intro">{{ t('agents.intro') }}</p>

    <p v-if="!account" class="hint">{{ t('agents.noServer') }}</p>
    <template v-else>
      <p v-if="loadFailed" class="problem">{{ t('agents.loadFailed') }}</p>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

      <section class="mcp" :aria-labelledby="`${id}-mcp`">
        <h2 :id="`${id}-mcp`">{{ t('agents.mcp.heading') }}</h2>
        <p class="hint">{{ t('agents.mcp.body') }}</p>
        <dl class="mcp-address">
          <dt>{{ t('agents.mcp.address') }}</dt>
          <dd>
            <code translate="no" data-mcp-address>{{ mcpEndpoint() }}</code>
            <MbButton
              variant="quiet"
              size="sm"
              :aria-label="t('agents.mcp.copyLabel')"
              @click="copy(mcpEndpoint(), t('agents.mcp.address'))"
              >{{ t('agents.credentials.copy') }}</MbButton
            >
          </dd>
        </dl>
        <h3 :id="`${id}-prompts`">{{ t('agents.mcp.prompts') }}</h3>
        <p class="hint">{{ t('agents.mcp.promptsHint') }}</p>
        <dl class="prompts" :aria-labelledby="`${id}-prompts`">
          <div v-for="prompt in MCP_PROMPTS" :key="prompt">
            <dt>
              <code translate="no">{{ prompt }}</code>
            </dt>
            <dd>{{ t(`agents.mcp.prompt.${prompt}`) }}</dd>
          </div>
        </dl>
      </section>

      <section v-if="canRegister" :aria-labelledby="`${id}-register`">
        <h2 :id="`${id}-register`">{{ t('agents.register') }}</h2>
        <form class="register" novalidate @submit.prevent="register">
          <AgentFields v-model="draft" :admin="isAdmin" :name-error="nameError" />
          <div>
            <MbButton type="submit" :busy="registering">{{ t('agents.register.submit') }}</MbButton>
          </div>
        </form>
      </section>

      <section v-if="agents" :aria-labelledby="`${id}-agents`">
        <h2 :id="`${id}-agents`" ref="agentsHeading" tabindex="-1">
          {{ t('agents.list', { count: agents.length }) }}
        </h2>
        <EmptyState v-if="agents.length === 0" :heading="t('agents.emptyHeading')" :level="3">{{
          t('agents.emptyBody')
        }}</EmptyState>
        <ul v-else class="rows" :aria-labelledby="`${id}-agents`">
          <li v-for="agent in sortedAgents" :key="agent.actor.id" class="row">
            <div class="row-text">
              <p class="row-title">
                <span translate="no">{{ agent.actor.display_name }}</span>{{ ' '
                }}<span v-if="agent.status === 'disabled'" class="badge">{{
                  t('agents.status.disabled')
                }}</span
                ><span v-else-if="agent.paused_at" class="badge paused">{{
                  t('agents.status.paused')
                }}</span>
                <RouterLink
                  v-if="waitingByAgent.get(agent.actor.id)"
                  class="waiting"
                  :to="{ name: 'inbox', query: { agent: agent.actor.id } }"
                  >{{
                    t('agents.waiting', {
                      count: waitingByAgent.get(agent.actor.id),
                      name: agent.actor.display_name,
                    })
                  }}</RouterLink
                >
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
                {{
                  t('agents.scopes.granted', { scopes: scopesText(agent.details.granted_scopes) })
                }}
              </p>
              <template v-if="stats.get(agent.actor.id)">
                <p class="hint">{{ activityText(stats.get(agent.actor.id)!) }}</p>
                <p v-if="reviewText(stats.get(agent.actor.id)!)" class="hint">
                  {{ reviewText(stats.get(agent.actor.id)!) }}
                </p>
              </template>
              <p v-if="agent.status === 'active' && agent.paused_at" class="hint">
                {{ t('agents.pausedHint') }}
              </p>
              <p v-if="agent.status === 'active' && agent.client_id === null" class="hint">
                {{ t('agents.credentials.missing') }}
              </p>
            </div>
            <div v-if="canManage(agent)" class="row-actions">
              <MbButton
                variant="secondary"
                size="sm"
                :aria-label="t('agents.editLabel', { name: agent.actor.display_name })"
                @click="startEdit(agent)"
                >{{ t('agents.edit') }}</MbButton
              >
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
                  :busy="busy === agent.actor.id"
                  :data-pause-agent="agent.actor.id"
                  :aria-label="
                    t(agent.paused_at ? 'agents.resumeLabel' : 'agents.pauseLabel', {
                      name: agent.actor.display_name,
                    })
                  "
                  @click="setPaused(agent, !agent.paused_at)"
                  >{{ t(agent.paused_at ? 'agents.resume' : 'agents.pause') }}</MbButton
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
        v-model:open="confirmingEdit"
        :title="t('agents.edit.title', { name: editing?.actor.display_name ?? '' })"
        :description="t('agents.edit.body')"
        :close-label="t('agents.dialogClose')"
      >
        <AgentFields
          v-if="editing"
          v-model="editDraft"
          :admin="isAdmin"
          :name-error="editNameError"
          :granted="{
            autonomy: editing.details.autonomy_level,
            scopes: editing.details.granted_scopes,
          }"
        />
        <template #actions>
          <MbButton variant="secondary" @click="editing = undefined">{{
            t('agents.cancel')
          }}</MbButton>
          <MbButton variant="primary" :busy="busy !== undefined" @click="save">{{
            t('agents.edit.save')
          }}</MbButton>
        </template>
      </MbDialog>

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
  </SettingsLayout>
</template>

<style scoped>
/* Proposals waiting for review: a highlight pill, the one thing in the row asking for action. */
.waiting {
  display: inline-flex;
  align-items: center;
  min-block-size: 1.5rem;
  margin-inline-start: var(--mb-space-2);
  padding-inline: var(--mb-space-2);
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-highlight);
  box-shadow: inset 0 0 0 1px var(--mb-color-highlight-edge);
  color: var(--mb-color-on-highlight);
  font-size: var(--mb-font-size-xs);
  font-weight: 600;
  text-decoration: none;
}

@media (hover: hover) {
  .waiting:hover {
    background-color: var(--mb-color-highlight-hover);
  }
}

@media (forced-colors: active) {
  .waiting {
    border: 1px solid LinkText;
  }
}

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

.mcp-address,
.prompts {
  display: grid;
  gap: var(--mb-space-3);
  margin: 0 0 var(--mb-space-4);
  max-inline-size: 48rem;
}

.mcp-address dt,
.prompts dt {
  font-weight: 600;
}

.mcp-address dd {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2);
  margin: 0;
}

.prompts dd {
  margin: var(--mb-space-1) 0 0;
}

.mcp-address code,
.prompts code {
  padding: var(--mb-space-1) var(--mb-space-2);
  border-radius: var(--mb-radius-sm);
  background: var(--mb-color-sunken);
  font-size: var(--mb-font-size-sm);
  overflow-wrap: anywhere;
}

.mcp h3 {
  margin-block: var(--mb-space-4) var(--mb-space-1);
  font-size: var(--mb-font-size-md);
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
