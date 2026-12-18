<script setup lang="ts">
import { announce, MbButton, MbSwitch } from '@meadowboard/ui';
import { computed, ref, useId, watch } from 'vue';
import { useAccount } from '../connection/account.ts';
import { negotiateLocale, SUPPORTED_LOCALES, useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { localeFirstDay } from '../i18n/region.ts';
import { useInstall } from '../install.ts';
import { usePageTitle } from '../page-title.ts';
import NotificationSettings from './NotificationSettings.vue';
import SecuritySettings from './SecuritySettings.vue';
import SectionNav from './SectionNav.vue';
import { shortcutsOpen, singleKeyShortcuts } from '../shortcuts/state.ts';
import {
  CONTRAST_CHOICES,
  DENSITY_CHOICES,
  MOTION_CHOICES,
  SIDEBAR_CHOICES,
  THEME_CHOICES,
  TIME_FORMAT_CHOICES,
  usePreferences,
  WEEK_START_CHOICES,
} from '../preferences.ts';

const i18n = useI18n();
const { t } = i18n;
const id = useId();
const preferences = usePreferences();
usePageTitle(() => t('preferences.heading'));

/** Each language by its own name, so people can find theirs whatever is showing now. */
function endonym(locale: string): string {
  return new Intl.DisplayNames([locale], { type: 'language' }).of(locale) ?? locale;
}

/**
 * The sidebar side is stored as start or end so it follows the writing direction, but people
 * think of it as left or right, so name it by where it actually goes now.
 */
function sideName(side: (typeof SIDEBAR_CHOICES)[number]): string {
  void i18n.locale.value; // Re-evaluate when the language (and so maybe the direction) changes.
  const rtl = getComputedStyle(document.documentElement).direction === 'rtl';
  const left = (side === 'start') !== rtl;
  return t(left ? 'preferences.sidebar.left' : 'preferences.sidebar.right');
}

/** A Monday, a Saturday and a Sunday, to name the days in the person's language. */
const DAY_OF = { monday: 4, saturday: 2, sunday: 3 } as const;
const formatLocale = computed(() => formattingLocale(i18n.locale.value));

function dayName(day: keyof typeof DAY_OF): string {
  return i18n.d(Date.UTC(2027, 0, DAY_OF[day]), { weekday: 'long', timeZone: 'UTC' });
}

function weekStartName(choice: (typeof WEEK_START_CHOICES)[number]): string {
  if (choice !== 'system') return dayName(choice);
  const first = localeFirstDay(formatLocale.value);
  const day = first === 6 ? 'saturday' : first === 7 ? 'sunday' : 'monday';
  return t('preferences.region.system', { value: dayName(day) });
}

function timeFormatName(choice: (typeof TIME_FORMAT_CHOICES)[number]): string {
  if (choice !== 'system') return t(`preferences.timeFormat.${choice}`);
  const { hourCycle } = new Intl.DateTimeFormat(formatLocale.value, {
    hour: 'numeric',
  }).resolvedOptions();
  const twelve = hourCycle === 'h11' || hourCycle === 'h12';
  return t('preferences.region.system', {
    value: t(twelve ? 'preferences.timeFormat.12h' : 'preferences.timeFormat.24h'),
  });
}

/** Today at 14:30 with the chosen clock, as a live sample. */
const regionExample = computed(() => {
  const sample = new Date();
  sample.setHours(14, 30, 0, 0);
  return i18n.d(sample, { dateStyle: 'full', timeStyle: 'short' });
});

const account = useAccount();
const signingOut = ref(false);
const signOutError = ref(false);

async function signOut() {
  if (!account || signingOut.value) return;
  signingOut.value = true;
  signOutError.value = false;
  const result = await account.signOut();
  if (result === 'signed-out') {
    location.assign('/sign-in');
    return;
  }
  signingOut.value = false;
  signOutError.value = true;
  announce(t('preferences.account.signOutFailed'), { politeness: 'assertive' });
}

const { offer: installOffer, installed, install } = useInstall();
watch(installed, (value) => {
  if (value) announce(t('preferences.device.installed'));
});

// The page's sections, for the navigation beside them. Some depend on the device or account.
const sections = computed(() =>
  [
    { key: 'appearance', label: 'preferences.appearance', shown: true },
    { key: 'language', label: 'preferences.language', shown: true },
    { key: 'keyboard', label: 'preferences.keyboard', shown: true },
    {
      key: 'device',
      label: 'preferences.device',
      shown: Boolean(installOffer.value || installed.value),
    },
    { key: 'account', label: 'preferences.account', shown: Boolean(account) },
    { key: 'notifications', label: 'push.heading', shown: Boolean(account) },
    { key: 'security', label: 'security.heading', shown: Boolean(account) },
  ]
    .filter((section) => section.shown)
    .map((section) => ({ id: sectionId(section.key), label: t(section.label) })),
);
function sectionId(key: string) {
  return `preferences-${key}`;
}

const browserLocale = computed(() => negotiateLocale(navigator.languages));

// The app shell switches the language; announce it here, where the person chose it.
watch(i18n.locale, (locale) => {
  announce(t('preferences.language.changed', { language: endonym(locale) }));
});
</script>

<template>
  <h1 tabindex="-1">{{ t('preferences.heading') }}</h1>
  <p class="intro">{{ t('preferences.intro') }}</p>

  <SectionNav :sections="sections" :label="t('preferences.sections')">
    <section :id="sectionId('appearance')" tabindex="-1" :aria-labelledby="`${id}-appearance`">
      <h2 :id="`${id}-appearance`">{{ t('preferences.appearance') }}</h2>

      <fieldset class="setting">
        <legend>{{ t('preferences.theme') }}</legend>
        <div class="themes">
          <label v-for="choice in THEME_CHOICES" :key="choice" class="theme-choice">
            <input v-model="preferences.theme" type="radio" :name="`${id}-theme`" :value="choice" />
            <span class="preview" :class="`preview--${choice}`" aria-hidden="true">
              <span class="preview-side" />
              <span class="preview-main">
                <span class="preview-line preview-line--title" />
                <span class="preview-line" />
                <span class="preview-line preview-line--short" />
                <span class="preview-chip" />
              </span>
            </span>
            <span class="choice-name">{{ t(`preferences.theme.${choice}`) }}</span>
          </label>
        </div>
      </fieldset>

      <fieldset class="setting" :aria-describedby="`${id}-contrast-hint`">
        <legend>{{ t('preferences.contrast') }}</legend>
        <p :id="`${id}-contrast-hint`" class="hint">{{ t('preferences.contrast.hint') }}</p>
        <div class="segments">
          <label v-for="choice in CONTRAST_CHOICES" :key="choice" class="segment">
            <input
              v-model="preferences.contrast"
              type="radio"
              :name="`${id}-contrast`"
              :value="choice"
            />
            <span>{{ t(`preferences.contrast.${choice}`) }}</span>
          </label>
        </div>
      </fieldset>

      <fieldset class="setting" :aria-describedby="`${id}-density-hint`">
        <legend>{{ t('preferences.density') }}</legend>
        <p :id="`${id}-density-hint`" class="hint">{{ t('preferences.density.hint') }}</p>
        <div class="segments">
          <label v-for="choice in DENSITY_CHOICES" :key="choice" class="segment">
            <input
              v-model="preferences.density"
              type="radio"
              :name="`${id}-density`"
              :value="choice"
            />
            <span>{{ t(`preferences.density.${choice}`) }}</span>
          </label>
        </div>
      </fieldset>

      <fieldset class="setting" :aria-describedby="`${id}-motion-hint`">
        <legend>{{ t('preferences.motion') }}</legend>
        <p :id="`${id}-motion-hint`" class="hint">{{ t('preferences.motion.hint') }}</p>
        <div class="segments">
          <label v-for="choice in MOTION_CHOICES" :key="choice" class="segment">
            <input
              v-model="preferences.motion"
              type="radio"
              :name="`${id}-motion`"
              :value="choice"
            />
            <span>{{ t(`preferences.motion.${choice}`) }}</span>
          </label>
        </div>
      </fieldset>

      <fieldset class="setting">
        <legend>{{ t('preferences.sidebar') }}</legend>
        <div class="segments">
          <label v-for="choice in SIDEBAR_CHOICES" :key="choice" class="segment">
            <input
              v-model="preferences.sidebar"
              type="radio"
              :name="`${id}-sidebar`"
              :value="choice"
            />
            <span>{{ sideName(choice) }}</span>
          </label>
        </div>
      </fieldset>
    </section>

    <section :id="sectionId('language')" tabindex="-1" :aria-labelledby="`${id}-language`">
      <h2 :id="`${id}-language`">{{ t('preferences.language') }}</h2>
      <div class="setting">
        <label :for="`${id}-language-select`" class="setting-label">
          {{ t('preferences.language.label') }}
        </label>
        <p :id="`${id}-language-hint`" class="hint">{{ t('preferences.language.hint') }}</p>
        <select
          :id="`${id}-language-select`"
          v-model="preferences.language"
          :aria-describedby="`${id}-language-hint`"
        >
          <option value="system">
            {{ t('preferences.language.system', { language: endonym(browserLocale) }) }}
          </option>
          <option
            v-for="locale in SUPPORTED_LOCALES"
            :key="locale"
            :value="locale"
            :lang="locale"
            translate="no"
          >
            {{ endonym(locale) }}
          </option>
        </select>
      </div>

      <fieldset class="setting" :aria-describedby="`${id}-region-example`">
        <legend>{{ t('preferences.weekStart') }}</legend>
        <div class="segments">
          <label v-for="choice in WEEK_START_CHOICES" :key="choice" class="segment">
            <input
              v-model="preferences.week_start"
              type="radio"
              :name="`${id}-week-start`"
              :value="choice"
            />
            <!-- A day's name comes from the locale's own data, already in the person's language. -->
            <span :translate="choice === 'system' ? undefined : 'no'">{{
              weekStartName(choice)
            }}</span>
          </label>
        </div>
      </fieldset>

      <fieldset class="setting" :aria-describedby="`${id}-region-example`">
        <legend>{{ t('preferences.timeFormat') }}</legend>
        <div class="segments">
          <label v-for="choice in TIME_FORMAT_CHOICES" :key="choice" class="segment">
            <input
              v-model="preferences.time_format"
              type="radio"
              :name="`${id}-time-format`"
              :value="choice"
            />
            <span>{{ timeFormatName(choice) }}</span>
          </label>
        </div>
      </fieldset>
      <p :id="`${id}-region-example`" class="hint example">
        {{ t('preferences.region.example', { example: regionExample }) }}
      </p>
    </section>

    <section
      :id="sectionId('keyboard')"
      tabindex="-1"
      :aria-labelledby="`${id}-keyboard`"
      class="keyboard"
    >
      <h2 :id="`${id}-keyboard`">{{ t('preferences.keyboard') }}</h2>
      <p class="hint">{{ t('preferences.keyboard.hint') }}</p>
      <MbSwitch
        v-model="singleKeyShortcuts"
        :label="t('preferences.keyboard.singleKeys')"
        :description="t('preferences.keyboard.singleKeysHint')"
      />
      <MbButton variant="secondary" aria-keyshortcuts="?" @click="shortcutsOpen = true">{{
        t('shortcuts.open')
      }}</MbButton>
    </section>

    <section
      v-if="installOffer || installed"
      :id="sectionId('device')"
      tabindex="-1"
      :aria-labelledby="`${id}-device`"
      class="device"
    >
      <h2 :id="`${id}-device`">{{ t('preferences.device') }}</h2>
      <p v-if="installed" class="hint">{{ t('preferences.device.installed') }}</p>
      <template v-else>
        <p class="hint">{{ t('preferences.device.installHint') }}</p>
        <MbButton variant="secondary" @click="install">{{
          t('preferences.device.install')
        }}</MbButton>
      </template>
    </section>

    <section
      v-if="account"
      :id="sectionId('account')"
      tabindex="-1"
      :aria-labelledby="`${id}-account`"
    >
      <h2 :id="`${id}-account`">{{ t('preferences.account') }}</h2>
      <div class="setting">
        <p class="hint">
          {{ t('preferences.account.signedIn', { host: account.account.host }) }}
        </p>
        <p class="hint">{{ t('preferences.account.signOutHint') }}</p>
        <p v-if="signOutError" class="sign-out-error">
          {{ t('preferences.account.signOutFailed') }}
        </p>
        <div>
          <MbButton variant="secondary" :busy="signingOut" @click="signOut">{{
            t('preferences.account.signOut')
          }}</MbButton>
        </div>
      </div>
    </section>

    <section
      v-if="account"
      :id="sectionId('notifications')"
      tabindex="-1"
      :aria-labelledby="`${id}-notifications`"
    >
      <h2 :id="`${id}-notifications`">{{ t('push.heading') }}</h2>
      <NotificationSettings />
    </section>

    <section
      v-if="account"
      :id="sectionId('security')"
      tabindex="-1"
      :aria-labelledby="`${id}-security`"
    >
      <h2 :id="`${id}-security`">{{ t('security.heading') }}</h2>
      <SecuritySettings :account="account" />
    </section>
  </SectionNav>
</template>

<style scoped>
.sign-out-error {
  margin: 0;
  padding-inline-start: var(--mb-space-3);
  border-inline-start: 3px solid var(--mb-color-danger);
}

.intro {
  margin-block: 0 var(--mb-space-6);
  color: var(--mb-color-text-muted);
}

section {
  max-inline-size: 44rem;
}

.keyboard,
.device {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--mb-space-4);
}

.keyboard .hint {
  margin: 0;
}

/* The heading's rule spans the section, as in the others. */
.keyboard h2,
.device h2 {
  align-self: stretch;
}

h2 {
  margin-block: 0 var(--mb-space-2);
  padding-block-end: var(--mb-space-2);
  border-block-end: 1px solid var(--mb-color-hairline);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-weight: 650;
}

.setting {
  margin: 0;
  padding: var(--mb-space-4) 0;
  border: 0;
  border-block-end: 1px solid var(--mb-color-hairline);
  min-inline-size: 0;
}

legend,
.setting-label {
  display: block;
  float: inline-start;
  inline-size: 100%;
  padding: 0;
  font-weight: 600;
}

.hint {
  clear: both;
  margin-block: var(--mb-space-1) 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.themes,
.segments,
select {
  clear: both;
  margin-block-start: var(--mb-space-3);
}

/* Radios stay native and keyboard-operable; the visible control is the card or segment. */
input[type='radio'] {
  position: absolute;
  opacity: 0;
  inline-size: 1px;
  block-size: 1px;
  margin: 0;
}

.themes {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(9.5rem, 100%), 1fr));
  gap: var(--mb-space-3);
}

/* On a phone the three themes share one row, rather than leaving Dark alone on a second. */
@media (width < 40rem) {
  .themes {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--mb-space-2);
  }

  .theme-choice {
    padding: var(--mb-space-1);
  }
}

.theme-choice {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-2);
  padding: var(--mb-space-2);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-lg);
  background-color: var(--mb-color-raised);
  cursor: pointer;
}

.theme-choice:has(input:checked) {
  border-color: var(--mb-color-accent);
  box-shadow: inset 0 0 0 1px var(--mb-color-accent);
}

.theme-choice:has(input:focus-visible),
.segment:has(input:focus-visible) {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.choice-name {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  padding-inline: var(--mb-space-1);
  font-size: var(--mb-font-size-sm);
  font-weight: 500;
}

/* The selected choice gets a filled dot and weight, not only a coloured border. */
.choice-name::before {
  content: '';
  flex: none;
  inline-size: 0.75rem;
  block-size: 0.75rem;
  border: 1.5px solid var(--mb-color-border);
  border-radius: 50%;
  box-sizing: border-box;
}

.theme-choice:has(input:checked) .choice-name {
  font-weight: 650;
}

.theme-choice:has(input:checked) .choice-name::before {
  border: 0.25rem solid var(--mb-color-accent);
}

/* Miniature screens. Fixed colours on purpose: each shows its theme, whatever theme is on. */
.preview {
  display: flex;
  overflow: hidden;
  aspect-ratio: 16 / 10;
  border-radius: var(--mb-radius-md);
  --p-side: #f1f2ea;
  --p-bg: #fbfbf7;
  --p-ink: #0d1f17;
  --p-chip: #c9f26b;
  background: var(--p-bg);
}

.preview--dark {
  --p-side: #0f1813;
  --p-bg: #0a110d;
  --p-ink: #e6efe9;
}

.preview--system {
  background: linear-gradient(135deg, #fbfbf7 50%, #0a110d 50%);
  --p-side: transparent;
  --p-ink: #7b867e;
}

.preview-side {
  flex: 0 0 28%;
  background: var(--p-side);
}

.preview-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 0.3rem;
  padding: 0.6rem;
}

.preview-line {
  block-size: 0.25rem;
  border-radius: 999px;
  background: var(--p-ink);
  opacity: 0.35;
}

.preview-line--title {
  inline-size: 60%;
  block-size: 0.4rem;
  opacity: 0.9;
}

.preview-line--short {
  inline-size: 45%;
}

.preview-chip {
  inline-size: 30%;
  block-size: 0.45rem;
  margin-block-start: auto;
  margin-inline-start: auto;
  border-radius: 999px;
  background: var(--p-chip);
}

.segments {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 0.125rem;
  padding: 0.1875rem;
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-surface);
}

.segment {
  position: relative;
  display: inline-flex;
  align-items: center;
  min-block-size: calc(var(--mb-control-md) - 0.375rem);
  padding-inline: var(--mb-space-4);
  border: 1px solid transparent;
  border-radius: var(--mb-radius-pill);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  font-weight: 500;
  cursor: pointer;
}

.segment:has(input:checked) {
  border-color: var(--mb-color-hairline);
  background-color: var(--mb-color-raised);
  box-shadow: var(--mb-shadow-raised);
  color: var(--mb-color-text);
  font-weight: 650;
}

select {
  display: block;
  min-inline-size: min(18rem, 100%);
}

@media (forced-colors: active) {
  .theme-choice,
  .segment {
    border-color: CanvasText;
  }

  .theme-choice:has(input:checked),
  .segment:has(input:checked) {
    border: 3px solid Highlight;
  }

  .theme-choice:has(input:checked) .choice-name::before {
    border-color: Highlight;
  }

  .preview {
    forced-color-adjust: none;
  }
}
</style>
