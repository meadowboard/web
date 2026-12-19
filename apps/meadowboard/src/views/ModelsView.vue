<script setup lang="ts">
import { announce, MbButton, MbDialog, MbTextField } from '@meadowboard/ui';
import { computed, nextTick, onMounted, ref, useId } from 'vue';
import { useAccount } from '../connection/account.ts';
import {
  KINDS_FOR,
  listProviders,
  MODEL_ROLES,
  removeProvider,
  setProvider,
  type ModelRole,
  type ProviderInput,
  type ProviderKind,
  type Slots,
} from '../connection/models.ts';
import { useI18n } from '../i18n/index.ts';
import { usePageTitle } from '../page-title.ts';
import SettingsLayout from './SettingsLayout.vue';

const { t, d, n } = useI18n();
const id = useId();
const account = useAccount();
usePageTitle(() => t('models.heading'));

const slots = ref<Slots>();
/** `forbidden` for anyone but owners and admins. */
const loadProblem = ref<'forbidden' | 'failed'>();
const problem = ref<string>();
const busy = ref<ModelRole>();

async function load() {
  const answer = await listProviders();
  if (answer.kind === 'ok') slots.value = answer.value;
  else loadProblem.value = answer.reasonKey === 'permission.denied' ? 'forbidden' : 'failed';
}
onMounted(() => {
  if (account) void load();
});

const date = (iso: string) => d(new Date(iso), { dateStyle: 'medium' });
const host = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** Messages for the reasons the server can give; anything else is a generic failure. */
const REASONS: Record<string, string> = {
  'model_provider.unreachable': 'models.error.unreachable',
  'model_provider.role_unsupported': 'models.error.roleUnsupported',
  'model_provider.host_not_allowed': 'models.error.hostNotAllowed',
  'model_provider.secret_key_missing': 'models.error.secretKeyMissing',
  'model_provider.api_key_unreadable': 'models.error.keyUnreadable',
  'model_provider.not_found': 'models.error.gone',
  'problem.bad_request': 'models.error.invalid',
  'permission.denied': 'models.error.permission',
  'problem.unreachable': 'models.error.offline',
};

// Setting up or changing a slot.
interface Draft {
  role: ModelRole;
  kind: ProviderKind;
  baseUrl: string;
  model: string;
  dimensions: string;
  apiKey: string;
  noKey: boolean;
  /** Whether a key is stored now, which an empty key field keeps. */
  hasKey: boolean;
}
const draft = ref<Draft>();
const errors = ref<{ baseUrl?: string; model?: string; dimensions?: string }>({});
const editing = computed({
  get: () => draft.value !== undefined,
  set: (open) => {
    if (!open) draft.value = undefined;
  },
});

/** A sensible starting point for each kind. */
const DEFAULT_URL: Record<ProviderKind, string> = {
  openai_compatible: 'https://',
  anthropic: 'https://api.anthropic.com',
};

function edit(role: ModelRole) {
  const current = slots.value?.[role];
  errors.value = {};
  draft.value = current
    ? {
        role,
        kind: current.kind,
        baseUrl: current.base_url,
        model: current.model,
        dimensions: current.dimensions ? String(current.dimensions) : '',
        apiKey: '',
        noKey: !current.has_api_key,
        hasKey: current.has_api_key,
      }
    : {
        role,
        kind: 'openai_compatible',
        baseUrl: DEFAULT_URL.openai_compatible,
        model: '',
        dimensions: '',
        apiKey: '',
        noKey: false,
        hasKey: false,
      };
}

function setKind(kind: ProviderKind) {
  if (!draft.value) return;
  const untouched = draft.value.baseUrl === DEFAULT_URL[draft.value.kind];
  draft.value = {
    ...draft.value,
    kind,
    baseUrl: untouched ? DEFAULT_URL[kind] : draft.value.baseUrl,
  };
}

async function save() {
  const current = draft.value;
  if (!current || busy.value) return;
  problem.value = undefined;
  const baseUrl = current.baseUrl.trim();
  const model = current.model.trim();
  const dimensions = current.dimensions.trim();
  errors.value = {
    baseUrl: /^https?:\/\/[^\s/]+/.test(baseUrl) ? undefined : t('models.form.baseUrlInvalid'),
    model: model ? undefined : t('models.form.modelMissing'),
    dimensions:
      dimensions === '' || /^[1-9][0-9]{0,4}$/.test(dimensions)
        ? undefined
        : t('models.form.dimensionsInvalid'),
  };
  if (Object.values(errors.value).some(Boolean)) return;
  const input: ProviderInput = { kind: current.kind, base_url: baseUrl, model };
  if (current.role === 'embeddings' && dimensions) input.dimensions = Number(dimensions);
  if (current.noKey) input.api_key = null;
  else if (current.apiKey) input.api_key = current.apiKey;
  busy.value = current.role;
  const answer = await setProvider(current.role, input);
  busy.value = undefined;
  if (answer.kind === 'problem') {
    problem.value =
      answer.reasonKey === 'model_provider.unreachable' && answer.detail
        ? t('models.error.unreachableDetail', { detail: answer.detail })
        : t(REASONS[answer.reasonKey] ?? 'models.error.failed');
    return;
  }
  draft.value = undefined;
  slots.value = { ...slots.value!, [current.role]: answer.value };
  announce(t('models.saved', { role: t(`models.role.${current.role}`) }));
  await focusRole(current.role);
}

const headings = ref<Record<string, HTMLElement>>({});
async function focusRole(role: ModelRole) {
  await nextTick();
  headings.value[role]?.focus();
}

// Removing, after a confirmation.
const removing = ref<ModelRole>();
const confirmingRemove = computed({
  get: () => removing.value !== undefined,
  set: (open) => {
    if (!open) removing.value = undefined;
  },
});

async function remove() {
  const role = removing.value;
  if (!role || busy.value) return;
  problem.value = undefined;
  busy.value = role;
  const answer = await removeProvider(role);
  busy.value = undefined;
  removing.value = undefined;
  if (answer.kind === 'problem') {
    problem.value = t(REASONS[answer.reasonKey] ?? 'models.error.failed');
    return;
  }
  slots.value = { ...slots.value!, [role]: null };
  announce(t('models.removed', { role: t(`models.role.${role}`) }));
  await focusRole(role);
}
</script>

<template>
  <SettingsLayout :show-nav="Boolean(account)">
    <h1 tabindex="-1">{{ t('models.heading') }}</h1>
    <p class="intro">{{ t('models.intro') }}</p>

    <p v-if="!account" class="hint">{{ t('models.noServer') }}</p>
    <p v-else-if="loadProblem === 'forbidden'" class="hint">{{ t('models.forbidden') }}</p>
    <p v-else-if="loadProblem" class="problem">{{ t('models.loadFailed') }}</p>
    <template v-else-if="slots">
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <section v-for="role in MODEL_ROLES" :key="role" :aria-labelledby="`${id}-${role}`">
        <h2
          :id="`${id}-${role}`"
          :ref="(el) => el && (headings[role] = el as HTMLElement)"
          tabindex="-1"
        >
          {{ t(`models.role.${role}`) }}
        </h2>
        <p class="hint">{{ t(`models.role.${role}.hint`) }}</p>
        <template v-if="slots[role]">
          <dl class="facts">
            <div>
              <dt>{{ t('models.form.kind') }}</dt>
              <dd>{{ t(`models.kind.${slots[role]!.kind}`) }}</dd>
            </div>
            <div>
              <dt>{{ t('models.form.model') }}</dt>
              <dd translate="no">{{ slots[role]!.model }}</dd>
            </div>
            <div>
              <dt>{{ t('models.sendsTo') }}</dt>
              <dd translate="no">{{ host(slots[role]!.base_url) }}</dd>
            </div>
            <div>
              <dt>{{ t('models.form.apiKey') }}</dt>
              <dd>{{ t(slots[role]!.has_api_key ? 'models.key.stored' : 'models.key.none') }}</dd>
            </div>
          </dl>
          <p class="hint">{{ t('models.updated', { date: date(slots[role]!.updated_at) }) }}</p>
          <p v-if="slots[role]!.reembed" class="notice">
            {{
              t('models.reembed', {
                done: n(slots[role]!.reembed!.done),
                total: n(slots[role]!.reembed!.total),
              })
            }}
          </p>
          <div class="buttons">
            <MbButton
              variant="secondary"
              size="sm"
              :aria-label="t('models.changeLabel', { role: t(`models.role.${role}`) })"
              @click="edit(role)"
              >{{ t('models.change') }}</MbButton
            >
            <MbButton
              variant="secondary"
              size="sm"
              :aria-label="t('models.removeLabel', { role: t(`models.role.${role}`) })"
              @click="removing = role"
              >{{ t('models.remove') }}</MbButton
            >
          </div>
        </template>
        <template v-else>
          <p>{{ t('models.notSet') }}</p>
          <MbButton
            variant="secondary"
            size="sm"
            :aria-label="t('models.setUpLabel', { role: t(`models.role.${role}`) })"
            @click="edit(role)"
            >{{ t('models.setUp') }}</MbButton
          >
        </template>
      </section>

      <MbDialog
        v-model:open="editing"
        :title="t('models.form.title', { role: draft ? t(`models.role.${draft.role}`) : '' })"
        :description="t('models.form.body')"
        :close-label="t('models.close')"
      >
        <form v-if="draft" :id="`${id}-form`" class="form" novalidate @submit.prevent="save">
          <div class="field">
            <label :for="`${id}-kind`">{{ t('models.form.kind') }}</label>
            <select
              :id="`${id}-kind`"
              :value="draft.kind"
              @change="setKind(($event.target as HTMLSelectElement).value as ProviderKind)"
            >
              <option v-for="kind in KINDS_FOR[draft.role]" :key="kind" :value="kind">
                {{ t(`models.kind.${kind}`) }}
              </option>
            </select>
          </div>
          <MbTextField
            v-model="draft.baseUrl"
            type="url"
            :label="t('models.form.baseUrl')"
            :description="t(`models.form.baseUrlHint.${draft.kind}`)"
            :error="errors.baseUrl"
            autocomplete="off"
            required
            autocapitalize="off"
            enterkeyhint="done"
          />
          <MbTextField
            v-model="draft.model"
            :label="t('models.form.model')"
            :error="errors.model"
            autocomplete="off"
            required
            autocapitalize="off"
            enterkeyhint="done"
          />
          <MbTextField
            v-if="draft.role === 'embeddings'"
            v-model="draft.dimensions"
            inputmode="numeric"
            :label="t('models.form.dimensions')"
            :description="t('models.form.dimensionsHint')"
            :error="errors.dimensions"
            autocomplete="off"
            autocapitalize="off"
            enterkeyhint="done"
          />
          <label class="choice">
            <input v-model="draft.noKey" type="checkbox" />
            <span>{{ t('models.form.noKey') }}</span>
          </label>
          <MbTextField
            v-if="!draft.noKey"
            v-model="draft.apiKey"
            type="password"
            :label="t('models.form.apiKey')"
            :description="t(draft.hasKey ? 'models.form.apiKeyKeep' : 'models.form.apiKeyHint')"
            autocomplete="off"
            autocapitalize="off"
            enterkeyhint="done"
          />
        </form>
        <template #actions>
          <MbButton variant="secondary" @click="draft = undefined">{{
            t('models.cancel')
          }}</MbButton>
          <MbButton type="submit" :form="`${id}-form`" :busy="busy !== undefined">{{
            t(busy ? 'models.form.testing' : 'models.form.save')
          }}</MbButton>
        </template>
      </MbDialog>

      <MbDialog
        v-model:open="confirmingRemove"
        :title="t('models.removeTitle', { role: removing ? t(`models.role.${removing}`) : '' })"
        :description="t(`models.removeBody.${removing ?? 'chat'}`)"
        :close-label="t('models.close')"
      >
        <template #actions>
          <MbButton variant="secondary" autofocus @click="removing = undefined">{{
            t('models.cancel')
          }}</MbButton>
          <MbButton variant="danger" :busy="busy !== undefined" @click="remove">{{
            t('models.remove')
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
  margin-block: var(--mb-space-1) var(--mb-space-3);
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

.notice {
  margin-block: 0 var(--mb-space-3);
  padding-inline-start: var(--mb-space-2);
  border-inline-start: 3px solid var(--mb-color-highlight-edge);
  font-size: var(--mb-font-size-sm);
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

.field {
  display: grid;
  gap: var(--mb-space-1);
}

.field label {
  font-weight: 600;
}

select {
  min-block-size: var(--mb-control-md);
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

@media (forced-colors: active) {
  .notice {
    border-color: CanvasText;
  }
}
</style>
