<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { listChangeSets, type ChangeSet } from '../connection/change-sets.ts';
import { canApplyChanges, useMe } from '../connection/me.ts';
import { listProviders, type ModelProvider } from '../connection/models.ts';
import { listPlaybooks, type PlaybookSummary } from '../connection/playbooks.ts';
import { useI18n } from '../i18n/index.ts';
import { useOnline } from '../online.ts';
import NewProjectButton from '../views/NewProjectButton.vue';
import DescribeWork from './DescribeWork.vue';
import LanguageNote from './LanguageNote.vue';
import NameWorkspace from './NameWorkspace.vue';
import PlaybookCards from './PlaybookCards.vue';
import { workspaceNameState } from '../workspace-name.ts';

/**
 * Offered in place of the empty project list while the workspace has no project: owners and
 * admins start from a playbook, members draft a setup for review. Guests see nothing here.
 */
const { t, locale } = useI18n();
const me = useMe();
const online = useOnline();
const admin = computed(() => canApplyChanges(me.value));
/** Null once the server says the workspace has no name; undefined while that isn't known. */
const { saved: workspaceName } = workspaceNameState();

/**
 * The workspace's chat model, once known. While the answer is pending the page shows the
 * playbooks, and adds the description field when there is a model, so nothing moves up.
 */
const chat = ref<ModelProvider | null>();

const playbooks = ref<PlaybookSummary[]>();
const drafts = ref<ChangeSet[]>([]);
watch(
  [admin, locale, online],
  async () => {
    if (!admin.value || !online.value) return;
    const [list, open] = await Promise.all([
      listPlaybooks(fetch, locale.value),
      listChangeSets({ status: 'open', limit: 100 }),
    ]);
    if (list.kind === 'ok') playbooks.value = list.value.playbooks;
    if (chat.value === undefined) {
      const providers = await listProviders();
      if (providers.kind === 'ok') chat.value = providers.value.chat;
    }
    const id = me.value?.actor.id;
    if (open.kind === 'ok' && id)
      drafts.value = open.value.change_sets.filter(
        (s) => s.author_actor_id === id || s.on_behalf_of_actor_id === id,
      );
  },
  { immediate: true },
);
</script>

<template>
  <p v-if="me?.role === 'guest'" class="hint">{{ t('projects.empty') }}</p>
  <section v-else-if="me" class="first-run" aria-labelledby="first-run-heading" data-first-run>
    <template v-if="!online">
      <h2 id="first-run-heading">{{ t('firstRun.heading') }}</h2>
      <p>{{ t('firstRun.offline') }}</p>
      <NewProjectButton />
    </template>
    <template v-else-if="admin">
      <h2 id="first-run-heading">{{ t('firstRun.heading') }}</h2>
      <NameWorkspace v-if="workspaceName === null" />
      <ul v-if="drafts.length > 0" class="drafts">
        <li v-for="draft in drafts" :key="draft.id">
          <RouterLink
            class="continue"
            :to="{ name: 'change-set', params: { changeSetId: draft.id } }"
          >
            {{ t('firstRun.continue', { title: draft.title, count: draft.steps.length }) }}
          </RouterLink>
        </li>
      </ul>
      <template v-if="chat">
        <p class="body">{{ t('firstRun.describe.body') }}</p>
        <DescribeWork :chat="chat" :primary="drafts.length === 0" />
        <h3 class="or">{{ t('firstRun.describe.or') }}</h3>
      </template>
      <p v-else class="body">{{ t('firstRun.body') }}</p>
      <LanguageNote />
      <PlaybookCards v-if="playbooks" :playbooks="playbooks" :heading-level="3" />
      <p v-else class="hint" aria-busy="true">{{ t('setup.loading') }}</p>
      <p v-if="chat === null" class="hint add-model">
        <RouterLink :to="{ name: 'models' }">{{ t('firstRun.addModel') }}</RouterLink>
      </p>
      <div class="empty-project">
        <p class="hint">{{ t('firstRun.empty') }}</p>
        <NewProjectButton />
      </div>
      <p class="hint import">
        <RouterLink :to="{ name: 'export' }">{{ t('firstRun.import') }}</RouterLink>
      </p>
    </template>
    <template v-else>
      <h2 id="first-run-heading">{{ t('firstRun.memberHeading') }}</h2>
      <p class="body">{{ t('firstRun.memberBody') }}</p>
      <RouterLink class="draft" :to="{ name: 'setup' }">{{ t('firstRun.draft') }}</RouterLink>
    </template>
  </section>
</template>

<style scoped>
.import {
  margin-block-start: var(--mb-space-4);
}

.first-run {
  max-inline-size: 42rem;
  margin-block: var(--mb-space-4) var(--mb-space-8);
}

h2 {
  margin-block: 0 var(--mb-space-2);
  font-size: var(--mb-font-size-xl);
}

.body {
  margin-block: 0 var(--mb-space-4);
  color: var(--mb-color-text-muted);
}

.hint {
  margin: 0;
  color: var(--mb-color-text-muted);
}

.drafts {
  margin: 0 0 var(--mb-space-4);
  padding: 0;
  list-style: none;
}

.continue,
.draft {
  display: inline-flex;
  align-items: center;
  min-block-size: 2.75rem;
  padding-inline: var(--mb-space-4);
  border-radius: var(--mb-radius-md);
  font-weight: 600;
  text-decoration: none;
}

.continue {
  background: var(--mb-color-highlight);
  color: var(--mb-color-on-highlight);
}

.draft {
  border: 1px solid var(--mb-color-border);
  color: var(--mb-color-text);
}

.or {
  margin-block: 0 var(--mb-space-3);
  font-size: var(--mb-font-size-base);
}

.add-model {
  margin-block-start: var(--mb-space-3);
}

.empty-project {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2) var(--mb-space-3);
  margin-block-start: var(--mb-space-6);
}

@media (forced-colors: active) {
  .continue,
  .draft {
    border: 1px solid LinkText;
  }
}
</style>
