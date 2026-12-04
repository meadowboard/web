<script setup lang="ts">
import { announce, MbButton, MbDialog } from '@meadowboard/ui';
import { computed, nextTick, onMounted, ref, useId } from 'vue';
import type { AccountContext } from '../connection/account.ts';
import {
  endSession,
  listConnections,
  listSessions,
  revokeConnection,
  type Connection,
  type Session,
} from '../connection/security.ts';
import { useI18n } from '../i18n/index.ts';
import { useRecords, type Actor } from '../workspace/index.ts';

const props = defineProps<{ account: AccountContext }>();

const { t, d, list } = useI18n();
const id = useId();

const sessions = ref<Session[] | undefined>();
const connections = ref<Connection[] | undefined>();
const loadFailed = ref(false);
const busy = ref<string | undefined>();
const sessionsHeading = ref<HTMLElement>();
const connectionsHeading = ref<HTMLElement>();

onMounted(async () => {
  const [s, c] = await Promise.all([listSessions(), listConnections()]);
  sessions.value = s;
  connections.value = c;
  loadFailed.value = !s || !c;
});

const actors = useRecords<Actor>('actor');
const actorName = (actorId: string) =>
  actors.value.find((actor) => actor.id === actorId)?.display_name;

const date = (iso: string) => d(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });
const method = (session: Session) => t(`security.session.method.${session.credential_kind}`);
const scopeList = (connection: Connection) =>
  list(connection.scopes.map((scope) => t(`authorize.scope.${scope.replace(':', '.')}`)));

async function end(session: Session) {
  if (busy.value) return;
  busy.value = session.id;
  const ok = await endSession(session.id);
  busy.value = undefined;
  if (!ok) {
    announce(t('security.failed'), { politeness: 'assertive' });
    return;
  }
  sessions.value = sessions.value?.filter((s) => s.id !== session.id);
  announce(t('security.session.ended'));
  // The button is gone; continue from the list's heading.
  await nextTick();
  sessionsHeading.value?.focus();
}

async function disconnect(connection: Connection) {
  if (busy.value) return;
  busy.value = connection.id;
  const ok = await revokeConnection(connection.id);
  busy.value = undefined;
  if (!ok) {
    announce(t('security.failed'), { politeness: 'assertive' });
    return;
  }
  connections.value = connections.value?.filter((c) => c.id !== connection.id);
  announce(t('security.connection.revoked', { client: connection.client.name }));
  await nextTick();
  connectionsHeading.value?.focus();
}

const confirming = ref(false);
const signingOut = ref(false);
const signOutFailed = ref(false);
const otherSessions = computed(() => sessions.value?.filter((s) => !s.current).length ?? 0);

async function signOutEverywhere() {
  if (signingOut.value) return;
  signingOut.value = true;
  signOutFailed.value = false;
  const result = await props.account.signOut(true);
  if (result === 'signed-out') {
    location.assign('/sign-in');
    return;
  }
  signingOut.value = false;
  confirming.value = false;
  signOutFailed.value = true;
  announce(t('security.everywhere.failed'), { politeness: 'assertive' });
}
</script>

<template>
  <div class="security">
    <p v-if="loadFailed" class="problem">{{ t('security.loadFailed') }}</p>

    <h3 :id="`${id}-sessions`" ref="sessionsHeading" tabindex="-1">
      {{ t('security.sessions') }}
    </h3>
    <p v-if="sessions === undefined && !loadFailed" class="hint" role="status">
      {{ t('security.loading') }}
    </p>
    <ul v-else-if="sessions" class="rows" :aria-labelledby="`${id}-sessions`">
      <li v-for="session in sessions" :key="session.id" class="row">
        <div class="row-text">
          <p class="row-title">
            {{ method(session) }}
            <span v-if="session.current" class="badge">{{ t('security.session.current') }}</span>
          </p>
          <p class="hint">
            {{ t('security.session.lastActive', { date: date(session.last_seen_at) }) }}
          </p>
          <p v-if="session.user_agent" class="hint agent" translate="no">
            {{ session.user_agent }}
          </p>
        </div>
        <MbButton
          v-if="!session.current"
          variant="secondary"
          size="sm"
          :busy="busy === session.id"
          :aria-label="
            t('security.session.endLabel', {
              method: method(session),
              date: date(session.last_seen_at),
            })
          "
          @click="end(session)"
          >{{ t('security.session.end') }}</MbButton
        >
      </li>
    </ul>

    <h3 :id="`${id}-connections`" ref="connectionsHeading" tabindex="-1">
      {{ t('security.connections') }}
    </h3>
    <p class="hint">{{ t('security.connections.hint') }}</p>
    <template v-if="connections">
      <p v-if="connections.length === 0" class="hint empty">
        {{ t('security.connections.none') }}
      </p>
      <ul v-else class="rows" :aria-labelledby="`${id}-connections`">
        <li v-for="connection in connections" :key="connection.id" class="row">
          <div class="row-text">
            <p class="row-title" translate="no">{{ connection.client.name }}</p>
            <p v-if="connection.client.client_host" class="hint">
              {{ t('security.connection.host', { host: connection.client.client_host }) }}
            </p>
            <p v-if="actorName(connection.actor_id)" class="hint">
              {{ t('security.connection.actsAs', { name: actorName(connection.actor_id) }) }}
            </p>
            <p class="hint">
              {{ t('security.connection.scopes', { scopes: scopeList(connection) }) }}
            </p>
            <p class="hint">
              {{
                connection.last_used_at
                  ? t('security.connection.lastUsed', {
                      created: date(connection.created_at),
                      used: date(connection.last_used_at),
                    })
                  : t('security.connection.created', { created: date(connection.created_at) })
              }}
            </p>
          </div>
          <MbButton
            variant="secondary"
            size="sm"
            :busy="busy === connection.id"
            :aria-label="t('security.connection.revokeLabel', { client: connection.client.name })"
            @click="disconnect(connection)"
            >{{ t('security.connection.revoke') }}</MbButton
          >
        </li>
      </ul>
    </template>

    <h3>{{ t('security.everywhere') }}</h3>
    <p class="hint">{{ t('security.everywhere.hint') }}</p>
    <p v-if="signOutFailed" class="problem">{{ t('security.everywhere.failed') }}</p>
    <div class="everywhere">
      <MbButton variant="secondary" @click="confirming = true">{{
        t('security.everywhere.button')
      }}</MbButton>
    </div>
    <MbDialog
      v-model:open="confirming"
      :title="t('security.everywhere.confirmTitle')"
      :description="
        t('security.everywhere.confirmBody', {
          sessions: otherSessions,
          connections: connections?.length ?? 0,
        })
      "
      :close-label="t('security.everywhere.close')"
    >
      <template #actions>
        <MbButton variant="secondary" autofocus @click="confirming = false">{{
          t('security.everywhere.cancel')
        }}</MbButton>
        <MbButton variant="danger" :busy="signingOut" @click="signOutEverywhere">{{
          t('security.everywhere.button')
        }}</MbButton>
      </template>
    </MbDialog>
  </div>
</template>

<style scoped>
h3 {
  margin-block: var(--mb-space-5) 0;
  font-size: var(--mb-font-size-md);
  font-weight: 600;
}

h3:first-of-type {
  margin-block-start: var(--mb-space-2);
}

.hint {
  margin-block: var(--mb-space-1) 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  overflow-wrap: anywhere;
}

.rows {
  margin: var(--mb-space-2) 0 0;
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

.badge {
  padding: 0 var(--mb-space-2);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-pill);
  font-size: var(--mb-font-size-xs);
  font-weight: 500;
}

.agent {
  font-size: var(--mb-font-size-xs);
}

.everywhere {
  margin-block-start: var(--mb-space-3);
}

.problem {
  margin-block: var(--mb-space-2) 0;
  padding-inline-start: var(--mb-space-3);
  border-inline-start: 3px solid var(--mb-color-danger);
}

@media (forced-colors: active) {
  .badge {
    border-color: CanvasText;
  }
}
</style>
