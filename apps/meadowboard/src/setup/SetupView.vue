<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import { listChangeSets, type ChangeSet } from '../connection/change-sets.ts';
import { canApplyChanges, useMe } from '../connection/me.ts';
import { listProviders, type ModelProvider } from '../connection/models.ts';
import { listPlaybooks, type PlaybookSummary } from '../connection/playbooks.ts';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import SettingsLayout from '../views/SettingsLayout.vue';
import DescribeWork from './DescribeWork.vue';
import LanguageNote from './LanguageNote.vue';
import PlaybookCards from './PlaybookCards.vue';

const { t, locale } = useI18n();
usePageTitle(() => t('setup.heading'));
const account = useAccount();
const me = useMe();

const playbooks = ref<PlaybookSummary[]>();
const failed = ref(false);
watch(
  locale,
  async () => {
    // Without a server there are no playbooks to list.
    if (!account) return;
    const answer = await listPlaybooks(fetch, locale.value);
    failed.value = answer.kind === 'problem';
    if (answer.kind === 'ok') playbooks.value = answer.value.playbooks;
  },
  { immediate: true },
);

/** Open change sets drafted by or for the caller, to continue. */
const drafts = ref<ChangeSet[]>([]);
watch(
  me,
  async (value) => {
    if (!value) return;
    const answer = await listChangeSets({ status: 'open', limit: 100 });
    if (answer.kind !== 'ok') return;
    drafts.value = answer.value.change_sets.filter(
      (s) => s.author_actor_id === value.actor.id || s.on_behalf_of_actor_id === value.actor.id,
    );
  },
  { immediate: true },
);
const hasDrafts = computed(() => drafts.value.length > 0);

/** Owners and admins can describe their work to the assistant when there is a chat model. */
const admin = computed(() => canApplyChanges(me.value));
const chat = ref<ModelProvider | null>();
watch(
  admin,
  async (value) => {
    if (!value || chat.value !== undefined) return;
    const answer = await listProviders();
    if (answer.kind === 'ok') chat.value = answer.value.chat;
  },
  { immediate: true },
);
</script>

<template>
  <SettingsLayout :show-nav="Boolean(account)">
    <h1 tabindex="-1">{{ t('setup.heading') }}</h1>
    <p class="intro">{{ t('setup.intro') }}</p>

    <section v-if="hasDrafts" class="block" aria-labelledby="setup-continue">
      <h2 id="setup-continue">{{ t('setup.continue') }}</h2>
      <ul class="drafts">
        <li v-for="draft in drafts" :key="draft.id">
          <RouterLink :to="{ name: 'change-set', params: { changeSetId: draft.id } }">
            <span translate="no">{{ draft.title }}</span>
          </RouterLink>
          <span class="meta">{{ t('setup.draftCount', { count: draft.steps.length }) }}</span>
        </li>
      </ul>
    </section>

    <section v-if="admin && chat" class="block" aria-labelledby="setup-describe">
      <h2 id="setup-describe">{{ t('setup.describe') }}</h2>
      <DescribeWork :chat="chat" :primary="!hasDrafts" />
    </section>

    <section class="block" aria-labelledby="setup-playbooks">
      <h2 id="setup-playbooks">{{ t('setup.fromPlaybook') }}</h2>
      <p class="hint">{{ t('setup.fromPlaybookHint') }}</p>
      <LanguageNote v-if="admin" />
      <p v-if="!account" class="hint">{{ t('setup.noServer') }}</p>
      <p v-else-if="failed" class="hint">{{ t('setup.loadFailed') }}</p>
      <p v-else-if="!playbooks" class="hint" aria-busy="true">{{ t('setup.loading') }}</p>
      <PlaybookCards v-else :playbooks="playbooks" :heading-level="3" />
      <p v-if="admin && chat === null" class="hint add-model">
        <RouterLink :to="{ name: 'models' }">{{ t('firstRun.addModel') }}</RouterLink>
      </p>
    </section>
  </SettingsLayout>
</template>

<style scoped>
.intro {
  max-inline-size: 44rem;
  margin-block: 0 var(--mb-space-6);
  color: var(--mb-color-text-muted);
}

.block {
  margin-block-end: var(--mb-space-8);
}

.block h2 {
  margin-block: 0 var(--mb-space-2);
  font-size: var(--mb-font-size-lg);
}

.hint {
  margin-block: 0 var(--mb-space-4);
  color: var(--mb-color-text-muted);
}

.drafts {
  display: grid;
  gap: var(--mb-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.drafts li {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 var(--mb-space-2);
}

.drafts a {
  display: inline-flex;
  align-items: center;
  min-block-size: 1.5rem;
  font-weight: 550;
}

.meta {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}
</style>
