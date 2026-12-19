<script setup lang="ts">
import { announce, MbIcon } from '@meadowboard/ui';
import { computed, ref, useId } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { embedCode, embedUrl, type EmbedView } from './embed.ts';

/**
 * "Embed": the HTML that shows this project's roadmap or board on another site, ready to copy.
 * A disclosure, so it costs the page nothing until someone asks for it.
 */
const props = defineProps<{ projectKey: string; projectName: string }>();
const { t } = useI18n();
const id = useId();
const view = ref<EmbedView>('roadmap');
const src = computed(() => embedUrl(location.origin, props.projectKey, view.value));
const code = computed(() =>
  embedCode(
    src.value,
    view.value === 'board'
      ? t('public.title.board', { project: props.projectName })
      : t('public.title.roadmap', { project: props.projectName }),
  ),
);

async function copy() {
  try {
    await navigator.clipboard.writeText(code.value);
    announce(t('public.embed.copied'));
  } catch {
    announce(t('public.embed.notCopied'));
  }
}
</script>

<template>
  <details class="embed-code">
    <summary>
      <MbIcon name="copy" />
      {{ t('public.embed.toggle') }}
    </summary>
    <div class="panel">
      <p class="help">{{ t('public.embed.help') }}</p>
      <fieldset class="choice">
        <legend>{{ t('public.embed.view') }}</legend>
        <label>
          <input v-model="view" type="radio" :name="`${id}-view`" value="roadmap" />
          {{ t('public.view.roadmap') }}
        </label>
        <label>
          <input v-model="view" type="radio" :name="`${id}-view`" value="board" />
          {{ t('public.view.board') }}
        </label>
      </fieldset>
      <label class="code-label" :for="`${id}-code`">{{ t('public.embed.code') }}</label>
      <textarea
        :id="`${id}-code`"
        class="code"
        readonly
        rows="5"
        spellcheck="false"
        translate="no"
        :value="code"
        @focus="($event.target as HTMLTextAreaElement).select()"
      ></textarea>
      <p class="hint">{{ t('public.embed.theme') }}</p>
      <div class="actions">
        <button type="button" class="action action--primary" @click="copy">
          <MbIcon name="copy" />
          {{ t('public.embed.copy') }}
        </button>
        <a class="action" :href="src" target="_blank" rel="noopener">
          <MbIcon name="external" />
          {{ t('public.embed.preview') }}
          <span class="mb-visually-hidden">{{ t('public.embed.newTab') }}</span>
        </a>
      </div>
    </div>
  </details>
</template>

<style scoped>
.embed-code {
  /* Lines up with the view links inside their pill. */
  padding-block-start: var(--mb-space-1);
}

.embed-code > summary {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1-5);
  min-block-size: var(--mb-control-md);
  padding-inline: var(--mb-space-3);
  border-radius: var(--mb-radius-pill);
  color: var(--mb-color-text-muted);
  font-weight: 550;
  list-style: none;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  user-select: none;
}

.embed-code > summary::-webkit-details-marker {
  display: none;
}

.embed-code[open] > summary {
  background-color: var(--mb-color-hover);
  color: var(--mb-color-text);
}

@media (hover: hover) {
  .embed-code > summary:hover {
    background-color: var(--mb-color-hover);
    color: var(--mb-color-text);
  }
}

.panel {
  display: grid;
  gap: var(--mb-space-3);
  max-inline-size: 36rem;
  margin-block-start: var(--mb-space-2);
  padding: var(--mb-space-4);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-lg);
  background-color: var(--mb-color-raised);
  box-shadow: var(--mb-shadow-1);
}

.help,
.hint {
  margin: 0;
  color: var(--mb-color-text-muted);
}

.hint {
  font-size: var(--mb-font-size-xs);
}

.choice {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-1) var(--mb-space-4);
  margin: 0;
  padding: 0;
  border: 0;
}

.choice legend {
  float: inline-start;
  margin-inline-end: var(--mb-space-2);
  padding: 0;
  font-weight: 600;
}

.choice label {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1-5);
  min-block-size: var(--mb-control-sm);
}

.choice input {
  inline-size: 1rem;
  block-size: 1rem;
  margin: 0;
  accent-color: var(--mb-color-accent);
}

.code-label {
  font-weight: 600;
}

.code {
  box-sizing: border-box;
  inline-size: 100%;
  margin-block-start: calc(-1 * var(--mb-space-2));
  padding: var(--mb-space-2) var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-sm);
  background-color: var(--mb-color-sunken);
  color: var(--mb-color-text);
  font-family: var(--mb-font-mono);
  font-size: var(--mb-font-size-xs);
  line-height: 1.5;
  resize: vertical;
}

@media (pointer: coarse) {
  .code {
    font-size: 1rem;
  }
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
}

.action {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1-5);
  min-block-size: var(--mb-control-md);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-raised);
  color: var(--mb-color-text);
  font: inherit;
  font-weight: 550;
  text-decoration: none;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  user-select: none;
}

@media (hover: hover) {
  .action:hover {
    background-color: var(--mb-color-hover);
  }
}

.action--primary {
  border-color: var(--mb-color-accent);
  background-color: var(--mb-color-accent);
  color: var(--mb-color-on-accent);
}

@media (hover: hover) {
  .action--primary:hover {
    background-color: var(--mb-color-accent-hover);
  }
}

@media (forced-colors: active) {
  .panel {
    border-color: CanvasText;
  }
}
</style>
