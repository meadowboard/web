<script setup lang="ts">
import { announce, MbButton } from '@meadowboard/ui';
import { computed, nextTick, ref, useId } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { offerUndo } from '../undo.ts';
import { useEngine, useRecords, type Actor, type Item, type Proposal } from '../workspace/index.ts';
import ProposalChanges from './ProposalChanges.vue';
import RejectProposalDialog from './RejectProposalDialog.vue';

/**
 * The open proposals on an item, above its description: who proposes what, the changes, the
 * reason, and Approve and Reject, so a reviewer can decide without leaving the item. Shown only
 * while there are some. A rejection offers Undo. Read-only items show the proposals without the
 * buttons.
 */
const props = defineProps<{ item: Item; readOnly?: boolean }>();

const i18n = useI18n();
const { t } = i18n;
const engine = useEngine();
const id = useId();
const proposalRecords = useRecords<Proposal>('proposal');
const actors = useRecords<Actor>('actor');

/** Open proposals on this item, oldest first: they are worked from the front. */
const proposals = computed(() =>
  proposalRecords.value
    .filter((p) => p.status === 'open' && p.item_id === props.item.id)
    .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0)),
);

const actorName = (actorId: string | null | undefined) =>
  (actorId && actors.value.find((a) => a.id === actorId)?.display_name) || t('inbox.someone');

function byline(proposal: Proposal): string {
  return proposal.on_behalf_of_actor_id
    ? t('inbox.review.byOnBehalf', {
        proposer: actorName(proposal.proposer_actor_id),
        principal: actorName(proposal.on_behalf_of_actor_id),
      })
    : t('inbox.review.by', { proposer: actorName(proposal.proposer_actor_id) });
}

function changeText(proposal: Proposal): string {
  const args = proposal.mutation.args;
  return t('inbox.review.change', {
    name: proposal.mutation.name,
    item: props.item.title,
    title: typeof args.title === 'string' ? args.title : '',
  });
}

const list = ref<HTMLElement>();

/** After a decision, focus goes to the next proposal's Approve button, else the item's title. */
async function moveFocus(index: number) {
  await nextTick();
  const buttons = list.value?.querySelectorAll<HTMLElement>('[data-approve]');
  const next = buttons?.[Math.min(index, buttons.length - 1)];
  (next ?? document.querySelector<HTMLElement>('.title-heading'))?.focus();
}

async function approve(proposal: Proposal) {
  const index = proposals.value.indexOf(proposal);
  const change = changeText(proposal);
  await engine.mutate('approveProposal', { proposal_id: proposal.id });
  announce(t('inbox.review.approved', { change }));
  await moveFocus(index);
}

const rejecting = ref<Proposal>();
const rejectOpen = computed({
  get: () => rejecting.value !== undefined,
  set: (open) => {
    if (!open) rejecting.value = undefined;
  },
});

/**
 * Rejects a proposal with the reviewer's reason and offers Undo, which reopens it
 * (`reopenProposal`) and puts focus back on its Approve button.
 */
async function reject(proposal: Proposal, reason: string) {
  const index = proposals.value.indexOf(proposal);
  const change = changeText(proposal);
  const send = () =>
    engine.mutate('rejectProposal', {
      proposal_id: proposal.id,
      ...(reason ? { reason_md: reason } : {}),
    });
  const offer = () =>
    offerUndo(t, t('inbox.review.rejected', { change }), {
      undo: async () => {
        await engine.mutate('reopenProposal', { proposal_id: proposal.id });
        await nextTick();
        list.value
          ?.querySelector<HTMLElement>(`[data-proposal="${proposal.id}"] [data-approve]`)
          ?.focus();
      },
      redo: async () => {
        await send();
        offer();
      },
    });
  await send();
  offer();
  await moveFocus(index);
}
</script>

<template>
  <section v-if="proposals.length > 0" class="item-proposals" :aria-labelledby="`${id}-heading`">
    <div class="head">
      <h2 :id="`${id}-heading`">
        {{ t('item.proposals.heading', { count: proposals.length }) }}
      </h2>
      <RouterLink :to="{ name: 'inbox' }" class="review">{{
        t('item.proposals.review')
      }}</RouterLink>
    </div>
    <ul ref="list" class="list">
      <li v-for="proposal in proposals" :key="proposal.id" :data-proposal="proposal.id">
        <p class="change">{{ changeText(proposal) }}</p>
        <p class="meta">{{ byline(proposal) }}</p>
        <ProposalChanges :proposal="proposal" />
        <p v-if="proposal.rationale_md" class="rationale">{{ proposal.rationale_md }}</p>
        <div v-if="!readOnly" class="actions">
          <MbButton size="sm" data-approve @click="approve(proposal)">
            {{ t('inbox.review.approve') }}
            <span class="mb-visually-hidden">{{ changeText(proposal) }}</span>
          </MbButton>
          <MbButton size="sm" variant="secondary" @click="rejecting = proposal">
            {{ t('inbox.review.reject') }}
            <span class="mb-visually-hidden">{{ changeText(proposal) }}</span>
          </MbButton>
        </div>
      </li>
    </ul>
    <RejectProposalDialog
      v-if="rejecting"
      v-model:open="rejectOpen"
      :change="changeText(rejecting)"
      @reject="(reason: string) => reject(rejecting!, reason)"
    />
  </section>
</template>

<style scoped>
/* Dashed means proposed: the strip carries the agent colours and a dashed edge. */
.item-proposals {
  margin-block: var(--mb-space-4);
  padding: var(--mb-space-3) var(--mb-space-4);
  border: 1px dashed var(--mb-color-agent-line);
  border-radius: var(--mb-radius-md);
  background: var(--mb-color-agent-soft);
}

.head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--mb-space-2);
}

h2 {
  margin: 0;
  font-size: var(--mb-font-size-md);
}

.review {
  font-size: var(--mb-font-size-sm);
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.list > li {
  padding-block: var(--mb-space-3);
}

.list > li + li {
  border-block-start: 1px solid var(--mb-color-hairline);
}

.change {
  margin: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.meta {
  margin-block: var(--mb-space-1) 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.rationale {
  margin-block: var(--mb-space-2) 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
  margin-block-start: var(--mb-space-3);
}
</style>
