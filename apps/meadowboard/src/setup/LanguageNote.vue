<script setup lang="ts">
import { computed, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { getConfig } from '../connection/config.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';

/**
 * Playbooks create names once, in the workspace's language, and they never follow the reader.
 * When the page is shown in another language this says so, with a way to change it.
 */
const i18n = useI18n();
const { t } = i18n;

const workspaceLocale = ref<string>();
void getConfig().then((answer) => {
  if (answer.kind === 'ok') workspaceLocale.value = answer.value.settings.default_locale;
});

const shownIn = computed(() => formattingLocale(i18n.locale.value));
const language = (tag: string) => tag.split('-')[0]!.toLowerCase();
const differs = computed(
  () =>
    workspaceLocale.value !== undefined &&
    language(workspaceLocale.value) !== language(shownIn.value),
);
const name = computed(() => {
  const tag = workspaceLocale.value ?? '';
  try {
    return new Intl.DisplayNames([shownIn.value], { type: 'language' }).of(tag) ?? tag;
  } catch {
    return tag;
  }
});
</script>

<template>
  <p v-if="differs" class="language">
    {{ t('setup.language', { language: name }) }}
    <RouterLink :to="{ name: 'general' }">{{ t('setup.languageChange') }}</RouterLink>
  </p>
</template>

<style scoped>
.language {
  margin-block: 0 var(--mb-space-3);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}
</style>
