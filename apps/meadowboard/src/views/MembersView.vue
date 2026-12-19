<script setup lang="ts">
import { useOnline } from '../online.ts';
import { announce, MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { computed, nextTick, onMounted, ref, useId } from 'vue';
import { useAccount } from '../connection/account.ts';
import {
  listInvitations,
  listMembers,
  newInvitationId,
  ROLES,
  submitMembership,
  type Invitation,
  type Member,
  type Role,
} from '../connection/members.ts';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import SettingsLayout from './SettingsLayout.vue';

const { t, d, locale } = useI18n();
const id = useId();
const online = useOnline();
const account = useAccount();
usePageTitle(() => t('members.heading'));

const members = ref<Member[] | undefined>();
/** Pending invitations; `undefined` for people who may not manage members. */
const invitations = ref<Invitation[] | undefined>();
const loadFailed = ref(false);
const problem = ref<string>();
const busy = ref<string>();

const me = computed(() => members.value?.find((m) => m.actor.id === account?.account.actorId));
const canManage = computed(() => invitations.value !== undefined);
/** Only owners may give, change or take away the owner role. */
const isOwner = computed(() => me.value?.role === 'owner');
const assignable = computed(() => ROLES.filter((role) => role !== 'owner' || isOwner.value));

const sortedMembers = computed(() => {
  const collator = new Intl.Collator(locale.value);
  return (members.value ?? []).toSorted((a, b) =>
    collator.compare(a.actor.display_name, b.actor.display_name),
  );
});

async function load() {
  const [m, i] = await Promise.all([listMembers(), listInvitations()]);
  loadFailed.value = m === undefined || m === 'forbidden' || i === undefined;
  members.value = Array.isArray(m) ? m : [];
  invitations.value = Array.isArray(i) ? i : undefined;
}
onMounted(() => {
  if (account) void load();
});

const date = (iso: string) => d(new Date(iso), { dateStyle: 'medium' });

/** Messages for the reasons the server can give; anything else is a generic failure. */
const REASONS: Record<string, string> = {
  'member.already_member': 'members.error.alreadyMember',
  'invitation.already_pending': 'members.error.alreadyInvited',
  'member.last_owner': 'members.error.lastOwner',
  'permission.denied': 'members.error.permission',
  'actor.not_found': 'members.error.gone',
  'invitation.not_found': 'members.error.gone',
  'invitation.already_accepted': 'members.error.accepted',
  'mutation.args_invalid': 'members.error.emailInvalid',
  'problem.unreachable': 'members.error.unreachable',
};

function fail(reasonKey: string) {
  problem.value = t(REASONS[reasonKey] ?? 'members.error.failed');
}

// Inviting.
const email = ref('');
const role = ref<Role>('member');
const emailError = ref<string>();
const inviting = ref(false);

async function invite() {
  if (inviting.value || !online.value) return;
  problem.value = undefined;
  const address = email.value.trim();
  emailError.value = /^[^\s@]+@[^\s@]+$/.test(address)
    ? undefined
    : t('members.invite.emailInvalid');
  if (emailError.value) return;
  inviting.value = true;
  const result = await submitMembership('inviteMember', {
    invitation_id: newInvitationId(),
    email: address,
    role: role.value,
  });
  inviting.value = false;
  if (result.kind === 'rejected') {
    fail(result.reasonKey);
    return;
  }
  email.value = '';
  announce(t('members.invite.sent', { email: address }));
  await load();
}

async function revoke(invitation: Invitation) {
  if (busy.value) return;
  problem.value = undefined;
  busy.value = invitation.id;
  const result = await submitMembership('revokeInvitation', { invitation_id: invitation.id });
  busy.value = undefined;
  if (result.kind === 'rejected') {
    fail(result.reasonKey);
    return;
  }
  invitations.value = invitations.value?.filter((i) => i.id !== invitation.id);
  announce(t('members.invitations.revoked', { email: invitation.email }));
  await nextTick();
  invitationsHeading.value?.focus();
}
const invitationsHeading = ref<HTMLElement>();

async function changeRole(member: Member, event: Event) {
  const select = event.target as HTMLSelectElement;
  const next = select.value as Role;
  if (next === member.role) return;
  problem.value = undefined;
  busy.value = member.actor.id;
  const result = await submitMembership('changeMemberRole', {
    actor_id: member.actor.id,
    role: next,
  });
  busy.value = undefined;
  if (result.kind === 'rejected') {
    select.value = member.role;
    fail(result.reasonKey);
    return;
  }
  members.value = members.value?.map((m) =>
    m.actor.id === member.actor.id ? { ...m, role: next } : m,
  );
  announce(
    t('members.roleChanged', { name: member.actor.display_name, role: t(`members.role.${next}`) }),
  );
}

// Removing, after a confirmation.
const removing = ref<Member>();
const confirmingRemove = computed({
  get: () => removing.value !== undefined,
  set: (open) => {
    if (!open) removing.value = undefined;
  },
});

async function remove() {
  const member = removing.value;
  if (!member || busy.value) return;
  problem.value = undefined;
  busy.value = member.actor.id;
  const result = await submitMembership('removeMember', { actor_id: member.actor.id });
  busy.value = undefined;
  removing.value = undefined;
  if (result.kind === 'rejected') {
    fail(result.reasonKey);
    return;
  }
  members.value = members.value?.filter((m) => m.actor.id !== member.actor.id);
  announce(t('members.removed', { name: member.actor.display_name }));
  // The row and its button are gone, so focus moves to the list's heading.
  await nextTick();
  membersHeading.value?.focus();
}
const membersHeading = ref<HTMLElement>();
</script>

<template>
  <SettingsLayout :show-nav="Boolean(account)">
    <h1 tabindex="-1">{{ t('members.heading') }}</h1>
    <p class="intro">{{ t('members.intro') }}</p>

    <p v-if="!account" class="hint">{{ t('members.noServer') }}</p>
    <template v-else>
      <p v-if="loadFailed" class="problem">{{ t('members.loadFailed') }}</p>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

      <section v-if="canManage" :aria-labelledby="`${id}-invite`">
        <h2 :id="`${id}-invite`">{{ t('members.invite') }}</h2>
        <p class="hint">{{ t('members.invite.hint') }}</p>
        <form class="invite" novalidate @submit.prevent="invite">
          <MbTextField
            v-model="email"
            type="email"
            :label="t('members.invite.email')"
            :error="emailError"
            autocomplete="off"
            required
            autocapitalize="off"
            enterkeyhint="done"
          />
          <div class="field">
            <label :for="`${id}-role`">{{ t('members.invite.role') }}</label>
            <select :id="`${id}-role`" v-model="role">
              <option v-for="choice in assignable" :key="choice" :value="choice">
                {{ t(`members.role.${choice}`) }}
              </option>
            </select>
          </div>
          <div class="send">
            <MbButton
              type="submit"
              :busy="inviting"
              :unavailable="!online"
              :aria-describedby="online ? undefined : `${id}-invite-offline`"
              >{{ t('members.invite.send') }}</MbButton
            >
            <p v-if="!online" :id="`${id}-invite-offline`" class="hint">
              {{ t('app.onlineOnlyAction') }}
            </p>
          </div>
        </form>
      </section>

      <section v-if="canManage && invitations" :aria-labelledby="`${id}-invitations`">
        <h2 :id="`${id}-invitations`" ref="invitationsHeading" tabindex="-1">
          {{ t('members.invitations') }}
        </h2>
        <p v-if="invitations.length === 0" class="hint">{{ t('members.invitations.none') }}</p>
        <ul v-else class="rows" :aria-labelledby="`${id}-invitations`">
          <li v-for="invitation in invitations" :key="invitation.id" class="row">
            <div class="row-text">
              <p class="row-title" translate="no">{{ invitation.email }}</p>
              <p class="hint">
                {{
                  t('members.invitations.detail', {
                    role: t(`members.role.${invitation.role}`),
                    expires: date(invitation.expires_at),
                  })
                }}
              </p>
            </div>
            <MbButton
              variant="secondary"
              size="sm"
              :busy="busy === invitation.id"
              :aria-label="t('members.invitations.revokeLabel', { email: invitation.email })"
              @click="revoke(invitation)"
              >{{ t('members.invitations.revoke') }}</MbButton
            >
          </li>
        </ul>
      </section>

      <section v-if="members" :aria-labelledby="`${id}-members`">
        <h2 :id="`${id}-members`" ref="membersHeading" tabindex="-1">
          {{ t('members.list', { count: members.length }) }}
        </h2>
        <ul class="rows" :aria-labelledby="`${id}-members`">
          <li v-for="member in sortedMembers" :key="member.actor.id" class="row">
            <div class="row-text">
              <p class="row-title">
                <span translate="no">{{ member.actor.display_name }}</span>{{ ' '
                }}<span v-if="member.actor.id === me?.actor.id" class="badge">{{
                  t('members.you')
                }}</span>
              </p>
              <p v-if="member.email" class="hint" translate="no">{{ member.email }}</p>
              <p class="hint">{{ t('members.joined', { date: date(member.joined_at) }) }}</p>
            </div>
            <div class="row-actions">
              <template
                v-if="
                  canManage &&
                  (isOwner || member.role !== 'owner') &&
                  member.actor.id !== me?.actor.id
                "
              >
                <label class="mb-visually-hidden" :for="`${id}-role-${member.actor.id}`">{{
                  t('members.roleOf', { name: member.actor.display_name })
                }}</label>
                <select
                  :id="`${id}-role-${member.actor.id}`"
                  :value="member.role"
                  :disabled="busy === member.actor.id"
                  @change="changeRole(member, $event)"
                >
                  <option v-for="choice in assignable" :key="choice" :value="choice">
                    {{ t(`members.role.${choice}`) }}
                  </option>
                </select>
                <MbButton
                  variant="secondary"
                  size="sm"
                  :aria-label="t('members.removeLabel', { name: member.actor.display_name })"
                  @click="removing = member"
                  >{{ t('members.remove') }}</MbButton
                >
              </template>
              <span v-else class="role">{{ t(`members.role.${member.role}`) }}</span>
            </div>
          </li>
        </ul>
      </section>

      <MbDialog
        v-model:open="confirmingRemove"
        :title="t('members.removeTitle', { name: removing?.actor.display_name ?? '' })"
        :description="t('members.removeBody')"
        :close-label="t('members.removeClose')"
      >
        <template #actions>
          <MbButton variant="secondary" autofocus @click="removing = undefined">{{
            t('members.removeCancel')
          }}</MbButton>
          <MbButton variant="danger" :busy="busy !== undefined" @click="remove">{{
            t('members.removeConfirm')
          }}</MbButton>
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

.hint {
  margin-block: var(--mb-space-1) 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  overflow-wrap: anywhere;
}

.invite {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--mb-space-3);
  margin-block-start: var(--mb-space-3);
}

.invite > :first-child {
  flex: 1 1 16rem;
}

.send {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
}

.send .hint {
  margin: 0;
}

.field {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
}

.field label {
  font-weight: 600;
}

select {
  min-block-size: var(--mb-control-md);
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

.role {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.badge {
  padding: 0 var(--mb-space-2);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-pill);
  font-size: var(--mb-font-size-xs);
  font-weight: 500;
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
