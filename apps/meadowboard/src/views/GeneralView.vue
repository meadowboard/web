<script setup lang="ts">
import { announce, MbButton, toast } from '@meadowboard/ui';
import { computed, ref, useId } from 'vue';
import { useAccount } from '../connection/account.ts';
import { getConfig, type WorkspaceSettings } from '../connection/config.ts';
import { canApplyChanges, useMe } from '../connection/me.ts';
import { submitMutation } from '../connection/mutation.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { usePageTitle } from '../page-title.ts';
import { setWorkspaceName } from '../workspace-name.ts';
import { useServerEvents } from '../workspace/index.ts';
import {
  changedSettings,
  languageChoices,
  NAME_MAX_LENGTH,
  rebaseDraft,
  SETTING_KEYS,
  timeZoneChoices,
  WEEK_STARTS,
  weekdayName,
  type EditableSettings,
} from './general-settings.ts';
import SettingsLayout from './SettingsLayout.vue';

/**
 * Workspace-wide settings: the language of emails, notifications and setup names, the time zone
 * for due dates and schedules, and the first day of the week. Owners and admins change them;
 * everyone else sees them.
 */
const i18n = useI18n();
const { t } = i18n;
const id = useId();
usePageTitle(() => t('general.heading'));
const account = useAccount();
const me = useMe();
const canEdit = computed(() => canApplyChanges(me.value));

const saved = ref<EditableSettings>();
const draft = ref<EditableSettings>();
const failed = ref(false);
const saving = ref(false);

const pick = (s: WorkspaceSettings): EditableSettings =>
  Object.fromEntries(
    // An older server sends no name: the workspace has none.
    SETTING_KEYS.map((key) => [key, s[key] ?? null]),
  ) as unknown as EditableSettings;
const host = location.host;

async function load() {
  const answer = await getConfig();
  if (answer.kind !== 'ok') {
    failed.value = !saved.value;
    return;
  }
  const next = pick(answer.value.settings);
  // The draft is its own copy, so editing it doesn't change what is saved.
  draft.value =
    saved.value && draft.value ? rebaseDraft(draft.value, saved.value, next) : { ...next };
  saved.value = next;
  failed.value = false;
}
// Without a server there are no workspace settings to load.
if (account) void load();
useServerEvents('settings.', () => void load());

const changes = computed(() =>
  draft.value && saved.value ? changedSettings(draft.value, saved.value) : {},
);
const dirty = computed(() => Object.keys(changes.value).length > 0);

const locale = computed(() => formattingLocale(i18n.locale.value));
const languageName = (tag: string) => {
  try {
    return new Intl.DisplayNames([locale.value], { type: 'language' }).of(tag) ?? tag;
  } catch {
    return tag;
  }
};
const languages = computed(() => languageChoices(saved.value?.default_locale ?? 'en'));
const zones = computed(() =>
  timeZoneChoices(saved.value?.timezone ?? 'UTC', Intl.supportedValuesOf('timeZone')),
);

async function save() {
  if (!dirty.value || saving.value) return;
  saving.value = true;
  const answer = await submitMutation('updateWorkspaceSettings', { fields: changes.value });
  saving.value = false;
  if (answer.kind === 'applied') {
    const sent = changes.value;
    saved.value = { ...saved.value!, ...sent };
    draft.value = { ...draft.value!, name: saved.value.name };
    if ('name' in sent) setWorkspaceName(sent.name ?? null);
    announce(t('general.saved'));
    return;
  }
  if (answer.kind === 'proposed') return;
  toast((answer.kind === 'rejected' && answer.title) || t('general.saveFailed'), {
    kind: 'error',
  });
}
</script>

<template>
  <SettingsLayout :show-nav="Boolean(account)">
    <h1 tabindex="-1">{{ t('general.heading') }}</h1>
    <p class="intro">{{ t('general.intro') }}</p>
    <p v-if="!account" class="hint">{{ t('general.noServer') }}</p>
    <p v-else-if="failed" class="hint">{{ t('general.loadFailed') }}</p>
    <p v-else-if="!draft" class="hint" aria-busy="true">{{ t('general.loading') }}</p>
    <template v-else-if="!canEdit">
      <p class="hint">{{ t('general.readOnly') }}</p>
      <dl class="read-only">
        <div class="setting">
          <dt>{{ t('general.name') }}</dt>
          <dd v-if="draft.name" translate="no">{{ draft.name }}</dd>
          <dd v-else>{{ t('general.name.none', { host }) }}</dd>
        </div>
        <div class="setting">
          <dt>{{ t('general.language') }}</dt>
          <dd>{{ languageName(draft.default_locale) }}</dd>
        </div>
        <div class="setting">
          <dt>{{ t('general.timezone') }}</dt>
          <dd translate="no">{{ draft.timezone }}</dd>
        </div>
        <div class="setting">
          <dt>{{ t('general.weekStart') }}</dt>
          <dd>{{ weekdayName(draft.week_starts_on, locale) }}</dd>
        </div>
      </dl>
    </template>
    <form v-else @submit.prevent="save">
      <div class="setting">
        <label :for="`${id}-name`" class="setting-label">{{ t('general.name') }}</label>
        <p :id="`${id}-name-hint`" class="hint">{{ t('general.name.hint', { host }) }}</p>
        <input
          :id="`${id}-name`"
          type="text"
          :value="draft.name ?? ''"
          :maxlength="NAME_MAX_LENGTH"
          :aria-describedby="`${id}-name-hint`"
          autocomplete="organization"
          autocapitalize="words"
          enterkeyhint="done"
          translate="no"
          @input="draft.name = ($event.target as HTMLInputElement).value"
        />
      </div>
      <div class="setting">
        <label :for="`${id}-language`" class="setting-label">{{ t('general.language') }}</label>
        <p :id="`${id}-language-hint`" class="hint">{{ t('general.language.hint') }}</p>
        <select
          :id="`${id}-language`"
          v-model="draft.default_locale"
          :aria-describedby="`${id}-language-hint`"
        >
          <option v-for="tag in languages" :key="tag" :value="tag">
            {{ languageName(tag) }}
          </option>
        </select>
      </div>
      <div class="setting">
        <label :for="`${id}-timezone`" class="setting-label">{{ t('general.timezone') }}</label>
        <p :id="`${id}-timezone-hint`" class="hint">{{ t('general.timezone.hint') }}</p>
        <select
          :id="`${id}-timezone`"
          v-model="draft.timezone"
          :aria-describedby="`${id}-timezone-hint`"
          translate="no"
        >
          <option v-for="zone in zones" :key="zone" :value="zone">{{ zone }}</option>
        </select>
      </div>
      <div class="setting">
        <label :for="`${id}-week`" class="setting-label">{{ t('general.weekStart') }}</label>
        <select :id="`${id}-week`" v-model="draft.week_starts_on">
          <option v-for="day in WEEK_STARTS" :key="day" :value="day">
            {{ weekdayName(day, locale) }}
          </option>
        </select>
      </div>
      <div class="actions">
        <MbButton
          type="submit"
          :busy="saving"
          :unavailable="!dirty"
          :aria-describedby="dirty ? undefined : `${id}-unchanged`"
          >{{ t('general.save') }}</MbButton
        >
        <p v-if="!dirty" :id="`${id}-unchanged`" class="hint">{{ t('general.unchanged') }}</p>
      </div>
    </form>
  </SettingsLayout>
</template>

<style scoped>
.intro {
  max-inline-size: 44rem;
  margin-block: 0 var(--mb-space-6);
  color: var(--mb-color-text-muted);
}

form {
  max-inline-size: 44rem;
}

.setting {
  padding-block: var(--mb-space-4);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.setting-label {
  display: block;
  font-weight: 600;
}

.hint {
  margin-block: var(--mb-space-1) 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.read-only {
  max-inline-size: 44rem;
  margin: 0;
}

dt {
  font-weight: 600;
}

dd {
  margin: var(--mb-space-1) 0 0;
}

select,
input {
  display: block;
  min-inline-size: min(18rem, 100%);
  max-inline-size: 100%;
  margin-block-start: var(--mb-space-3);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-3);
  margin-block-start: var(--mb-space-5);
}

.actions .hint {
  margin: 0;
}
</style>
