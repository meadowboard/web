<script setup lang="ts">
import { announce, MbButton, MbDialog } from '@meadowboard/ui';
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import {
  askAssistant,
  assistantFailure,
  MAX_MESSAGE_LENGTH,
  type AssistantFailure,
} from '../connection/assistant.ts';
import { canApplyChanges, useMe } from '../connection/me.ts';
import { listProviders, type ModelProvider } from '../connection/models.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import MarkdownView from '../markdown/MarkdownView.vue';
import { usePageTitle } from '../page-title.ts';
import ActorAvatar from '../views/ActorAvatar.vue';
import NotFoundView from '../views/NotFoundView.vue';
import SettingsLayout from '../views/SettingsLayout.vue';
import {
  limitOf,
  loadConversation,
  requestFor,
  saveConversation,
  startOver,
  storageKey,
  withAnswer,
  withFailure,
  type Conversation,
} from './conversation.ts';
import { takeAssistantHandover } from './assistant-handover.ts';
import AssistantDraft from './AssistantDraft.vue';
import AssistantLayout from './AssistantLayout.vue';
import { useAssistantDraft } from './draft.ts';

/**
 * A conversation with the setup assistant, which drafts a configuration change set from what
 * the person says. Owners and admins with a session only. The assistant never applies anything:
 * its draft is reviewed and applied on the change set's page.
 */
const i18n = useI18n();
const { t } = i18n;
const id = useId();
usePageTitle(() => t('assistant.heading'));
const account = useAccount();
const me = useMe();
const allowed = computed(() => Boolean(account) && canApplyChanges(me.value));

const storage = (() => {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
})();
const key = account ? storageKey(account.account.host, account.account.actorId) : '';
const conversation = ref<Conversation>(loadConversation(storage, key));
watch(conversation, (value) => saveConversation(storage, key, value));

/** The language the assistant talks in: the one the app is shown in. */
const locale = computed(() => formattingLocale(i18n.locale.value));

const draft = ref('');
const composer = ref<HTMLTextAreaElement>();
const waiting = ref(false);
const started = ref(0);
const elapsed = ref(0);
let ticker: ReturnType<typeof setInterval> | undefined;
/** Why the last message got no answer, shown at the end of the log. */
const failure = ref<AssistantFailure>();
/** While the server is still busy with an earlier message, Send waits until then. */
const busyUntil = ref(0);
let busyTimer: ReturnType<typeof setTimeout> | undefined;
/** Cancels the message being answered; the server stops working on it too. */
let controller: AbortController | undefined;
/** The person stopped the last message, which stays in the composer. */
const stopped = ref(false);
/** How many times a message was stopped, so the draft is read again: steps done so far stay. */
const stops = ref(0);
onBeforeUnmount(() => {
  clearInterval(ticker);
  clearTimeout(busyTimer);
  controller?.abort();
});

const limit = computed(() => limitOf(conversation.value));
const tooLong = computed(() => draft.value.length > MAX_MESSAGE_LENGTH);
const canSend = computed(
  () => draft.value.trim().length > 0 && !tooLong.value && !waiting.value && busyUntil.value === 0,
);
const showCount = computed(() => draft.value.length >= MAX_MESSAGE_LENGTH - 500);

const EXAMPLES = ['assistant.examples.1', 'assistant.examples.2', 'assistant.examples.3'];
async function fillExample(key: string) {
  draft.value = t(key);
  await nextTick();
  composer.value?.focus();
}

const chat = ref<ModelProvider | null>();
void listProviders().then((answer) => {
  if (answer.kind === 'ok') chat.value = answer.value.chat;
});
const disclosure = computed(() => {
  if (!chat.value) return '';
  let host = chat.value.base_url;
  try {
    host = new URL(chat.value.base_url).host;
  } catch {
    // Not a URL: show it as stored.
  }
  return t('assistant.disclosure', { model: chat.value.model, host });
});

async function send() {
  const text = draft.value.trim();
  if (!canSend.value || limit.value === 'full') return;
  failure.value = undefined;
  stopped.value = false;
  waiting.value = true;
  started.value = Date.now();
  elapsed.value = 0;
  ticker = setInterval(() => {
    elapsed.value = Math.floor((Date.now() - started.value) / 1000);
  }, 1000);
  announce(t('assistant.working.announce'));
  const before = conversation.value;
  controller = new AbortController();
  const { signal } = controller;
  const answer = await askAssistant(requestFor(before, text, locale.value), (input, init) =>
    fetch(input, { ...init, signal }),
  );
  clearInterval(ticker);
  waiting.value = false;
  controller = undefined;
  if (signal.aborted) {
    stopped.value = true;
    stops.value += 1;
    announce(t('assistant.stopped'));
    await nextTick();
    composer.value?.focus();
    return;
  }
  if (answer.kind === 'ok') {
    conversation.value = withAnswer(before, text, answer.value, new Date().toISOString());
    draft.value = '';
    await nextTick();
    composer.value?.focus();
    return;
  }
  const failed = assistantFailure(answer);
  conversation.value = withFailure(before, failed);
  failure.value = failed;
  if (failed.kind === 'busy') {
    const seconds = failed.retryAfter ?? 5;
    busyUntil.value = Date.now() + seconds * 1000;
    busyTimer = setTimeout(() => (busyUntil.value = 0), seconds * 1000);
  }
}

/**
 * The first-run page can hand over the first message. It is sent once the caller is known to be
 * allowed, unless a conversation is already going; then it waits in the composer.
 */
const handedOver = takeAssistantHandover();
if (handedOver) {
  const stop = watch(
    allowed,
    (ok) => {
      if (!ok) return;
      queueMicrotask(() => stop());
      draft.value = handedOver;
      if (conversation.value.messages.length === 0 && !conversation.value.changeSetId) void send();
    },
    { immediate: true },
  );
}

/** Stops the message being answered. */
function stop() {
  controller?.abort();
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && waiting.value) {
    event.preventDefault();
    stop();
    return;
  }
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  void send();
}

const failureText = computed(() => {
  const f = failure.value;
  if (!f) return '';
  switch (f.kind) {
    case 'unavailable':
      return t('assistant.error.unavailable');
    case 'busy':
      return t('assistant.error.busy');
    case 'provider':
      return t('assistant.error.provider', { detail: f.detail ?? '' });
    case 'timeout':
      return t('assistant.error.timeout');
    case 'disabled':
      return t('assistant.error.disabled');
    case 'denied':
      return t('assistant.error.denied');
    case 'offline':
      return t('assistant.error.offline');
    default:
      return f.title ?? t('reason.unknown', { key: f.reasonKey });
  }
});
const draftKept = computed(() => {
  const f = failure.value;
  return (
    (f?.kind === 'provider' || f?.kind === 'timeout') && Boolean(conversation.value.changeSetId)
  );
});
const canRetry = computed(() => {
  const kind = failure.value?.kind;
  return kind === 'provider' || kind === 'timeout' || kind === 'offline' || kind === 'busy';
});

const confirmingStartOver = ref(false);
function requestStartOver() {
  if (conversation.value.changeSetId) confirmingStartOver.value = true;
  else void doStartOver(false);
}
async function doStartOver(keepDraft: boolean) {
  confirmingStartOver.value = false;
  conversation.value = startOver(conversation.value, keepDraft);
  failure.value = undefined;
  draft.value = '';
  announce(t(keepDraft ? 'assistant.continued' : 'assistant.startedOver'));
  await nextTick();
  composer.value?.focus();
}

const draftState = useAssistantDraft(
  () => conversation.value.changeSetId ?? undefined,
  () => `${conversation.value.messages.length}:${stops.value}`,
);
const { set: draftSet, described: draftDescribed, loading: draftLoading } = draftState;
const draftCount = computed(() => draftDescribed.value?.count ?? 0);
const draftTabLabel = computed(() =>
  draftSet.value
    ? t('assistant.draft.tab', { count: draftCount.value })
    : t('assistant.draft.label'),
);
const tab = ref<'conversation' | 'draft'>('conversation');
// A turn that changes the draft says so, without moving focus.
watch(draftCount, (count, before) => {
  if (count !== before && count > 0) announce(t('assistant.draft.updated', { count }));
});

const time = (iso: string) => i18n.d(new Date(iso), { timeStyle: 'short' });
const assistantActor = computed(() => ({
  kind: 'agent' as const,
  display_name: t('assistant.author.assistant'),
}));
</script>

<template>
  <NotFoundView v-if="!account || (me && !allowed)" />
  <SettingsLayout v-else :show-nav="true">
    <div class="assistant">
      <div class="heading">
        <h1 tabindex="-1">{{ t('assistant.heading') }}</h1>
        <MbButton
          v-if="conversation.messages.length > 0 || conversation.changeSetId"
          variant="quiet"
          :unavailable="waiting"
          @click="requestStartOver"
          >{{ t('assistant.startOver') }}</MbButton
        >
      </div>
      <p class="intro">{{ t('assistant.intro') }}</p>
      <p v-if="!me" class="hint" aria-busy="true">{{ t('assistant.loading') }}</p>
      <template v-else>
        <AssistantLayout
          v-model:tab="tab"
          :label="t('assistant.arrangement')"
          :conversation-label="t('assistant.conversation.tab')"
          :draft-label="draftTabLabel"
        >
          <template #conversation>
            <section class="conversation" :aria-label="t('assistant.log.label')">
              <div role="log" aria-live="polite" aria-relevant="additions" class="log">
                <article
                  v-for="(message, index) in conversation.messages"
                  :key="index"
                  class="message"
                  :class="message.role"
                  :aria-labelledby="`${id}-message-${index}`"
                >
                  <header class="meta">
                    <ActorAvatar
                      v-if="message.role === 'assistant'"
                      :actor="assistantActor"
                      size="xs"
                    />
                    <h2 :id="`${id}-message-${index}`" class="author">
                      {{
                        t(
                          message.role === 'user'
                            ? 'assistant.author.you'
                            : 'assistant.author.assistant',
                        )
                      }}
                    </h2>
                    <time :datetime="message.at">{{ time(message.at) }}</time>
                  </header>
                  <MarkdownView
                    v-if="message.role === 'assistant'"
                    :source="message.content"
                    :lang="locale"
                    :heading-level="3"
                  />
                  <p v-else class="text">{{ message.content }}</p>
                  <p v-if="message.role === 'assistant' && message.toolCalls" class="steps">
                    {{ t('assistant.steps', { count: message.toolCalls }) }}
                  </p>
                  <p v-if="message.truncated" class="steps">{{ t('assistant.truncated') }}</p>
                </article>
                <p v-if="waiting" class="working">
                  <ActorAvatar :actor="assistantActor" size="xs" />
                  <span>{{ t('assistant.working') }}</span>
                  <span class="elapsed" aria-hidden="true">{{
                    t('assistant.elapsed', { seconds: elapsed })
                  }}</span>
                </p>
                <p v-if="stopped" class="stopped">{{ t('assistant.stopped') }}</p>
                <div
                  v-if="failure"
                  class="failure"
                  role="group"
                  :aria-label="t('assistant.error.label')"
                >
                  <p>{{ failureText }}</p>
                  <p v-if="draftKept">{{ t('assistant.error.draftKept') }}</p>
                  <p v-if="failure.kind === 'unavailable'" class="links">
                    <RouterLink :to="{ name: 'models' }">{{
                      t('assistant.error.setUpModel')
                    }}</RouterLink>
                  </p>
                  <p v-if="failure.kind === 'disabled'" class="links">
                    <RouterLink :to="{ name: 'agents' }">{{
                      t('assistant.error.openAgents')
                    }}</RouterLink>
                  </p>
                  <MbButton
                    v-if="canRetry"
                    variant="secondary"
                    size="sm"
                    :unavailable="!canSend"
                    @click="send"
                    >{{ t('assistant.error.retry') }}</MbButton
                  >
                </div>
              </div>
              <div v-if="conversation.messages.length === 0 && !waiting" class="examples">
                <p :id="`${id}-examples`" class="hint">{{ t('assistant.examples.heading') }}</p>
                <ul :aria-labelledby="`${id}-examples`">
                  <li v-for="example in EXAMPLES" :key="example">
                    <MbButton variant="quiet" size="sm" @click="fillExample(example)">{{
                      t(example)
                    }}</MbButton>
                  </li>
                </ul>
              </div>
            </section>

            <p v-if="limit === 'near'" class="hint">{{ t('assistant.limit.near') }}</p>
            <div v-if="limit === 'full'" class="full">
              <p>{{ t('assistant.limit.reached') }}</p>
              <MbButton variant="primary" @click="doStartOver(true)">{{
                t('assistant.limit.continue')
              }}</MbButton>
            </div>
            <form v-else class="composer" @submit.prevent="send">
              <label :for="`${id}-message`" class="label">{{ t('assistant.message.label') }}</label>
              <p :id="`${id}-message-hint`" class="hint">{{ t('assistant.message.hint') }}</p>
              <textarea
                :id="`${id}-message`"
                ref="composer"
                v-model="draft"
                rows="3"
                :aria-describedby="`${id}-message-hint${showCount ? ` ${id}-count` : ''}`"
                :aria-invalid="tooLong || undefined"
                :aria-keyshortcuts="waiting ? 'Enter Escape' : 'Enter'"
                @keydown="onKeydown"
              ></textarea>
              <p v-if="showCount" :id="`${id}-count`" class="count" :class="{ over: tooLong }">
                {{ t('assistant.message.count', { count: draft.length, max: MAX_MESSAGE_LENGTH }) }}
              </p>
              <div class="send">
                <MbButton
                  v-if="waiting"
                  variant="secondary"
                  aria-keyshortcuts="Escape"
                  @click="stop"
                  >{{ t('assistant.stop') }}</MbButton
                >
                <MbButton type="submit" :busy="waiting" :unavailable="!canSend">{{
                  t('assistant.send')
                }}</MbButton>
              </div>
              <p v-if="disclosure" class="disclosure">{{ disclosure }}</p>
            </form>
          </template>
          <template #draft>
            <AssistantDraft :set="draftSet" :described="draftDescribed" :loading="draftLoading" />
          </template>
        </AssistantLayout>
      </template>

      <MbDialog
        v-model:open="confirmingStartOver"
        :title="t('assistant.startOver.title')"
        :description="t('assistant.startOver.body')"
        :close-label="t('assistant.startOver.cancel')"
      >
        <template #actions>
          <MbButton variant="secondary" autofocus @click="confirmingStartOver = false">{{
            t('assistant.startOver.cancel')
          }}</MbButton>
          <MbButton variant="primary" @click="doStartOver(false)">{{
            t('assistant.startOver.confirm')
          }}</MbButton>
        </template>
      </MbDialog>
    </div>
  </SettingsLayout>
</template>

<style scoped>
.assistant {
  max-inline-size: 80rem;
}

.conversation,
.composer,
.full {
  max-inline-size: 40rem;
}

.heading {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-3);
}

.heading h1 {
  margin: 0;
}

.intro,
.hint {
  color: var(--mb-color-text-muted);
}

.intro {
  margin-block: var(--mb-space-2) var(--mb-space-6);
}

.hint {
  margin-block: var(--mb-space-1) 0;
  font-size: var(--mb-font-size-sm);
}

.log {
  display: grid;
  gap: var(--mb-space-3);
}

.message {
  padding: var(--mb-space-3) var(--mb-space-4);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-md);
  background: var(--mb-color-raised);
  overflow-wrap: anywhere;
}

.message.assistant {
  border-inline-start: 3px solid var(--mb-color-agent-line);
}

.meta {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  margin-block-end: var(--mb-space-1);
}

.author {
  margin: 0;
  font-size: var(--mb-font-size-sm);
  font-weight: 650;
}

.meta time,
.steps,
.elapsed {
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
}

.text {
  margin: 0;
  white-space: pre-wrap;
}

.steps {
  margin: var(--mb-space-2) 0 0;
}

.working {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  margin: 0;
  color: var(--mb-color-text-muted);
}

.failure {
  padding: var(--mb-space-3) var(--mb-space-4);
  border-inline-start: 3px solid var(--mb-color-danger);
  border-radius: var(--mb-radius-sm);
  background: var(--mb-color-danger-surface);
}

.failure p {
  margin: 0 0 var(--mb-space-2);
}

.examples ul {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
  margin: var(--mb-space-2) 0 0;
  padding: 0;
  list-style: none;
}

.composer,
.full {
  margin-block-start: var(--mb-space-6);
}

.label {
  display: block;
  font-weight: 600;
}

textarea {
  display: block;
  box-sizing: border-box;
  inline-size: 100%;
  margin-block-start: var(--mb-space-2);
  resize: vertical;
}

.count {
  margin: var(--mb-space-1) 0 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.count.over {
  color: var(--mb-color-danger);
}

.send {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
  margin-block-start: var(--mb-space-3);
}

.stopped {
  margin: 0;
  color: var(--mb-color-text-muted);
}

.disclosure {
  margin-block: var(--mb-space-3) 0;
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-xs);
}
</style>
