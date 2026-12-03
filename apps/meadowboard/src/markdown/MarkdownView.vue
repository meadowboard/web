<script setup lang="ts">
import { computed } from 'vue';
import { renderMarkdown, shiftHeadings } from './render.ts';

const props = withDefaults(
  defineProps<{
    /** The markdown source. */
    source: string;
    /** The level of the heading the body sits under; body headings start one below it. */
    headingLevel?: number;
  }>(),
  { headingLevel: 2 },
);

const html = computed(() => {
  const template = document.createElement('template');
  // renderMarkdown escapes raw HTML and drops unsafe URLs, so its output is safe to parse.
  template.innerHTML = renderMarkdown(props.source);
  shiftHeadings(template.content, props.headingLevel);
  // A task's checkbox is named by its task's text (not by nested sub-lists).
  for (const box of template.content.querySelectorAll('li > input[type="checkbox"]')) {
    const text = [...box.parentElement!.childNodes]
      .filter((node) => !(node instanceof Element && /^(UL|OL)$/.test(node.tagName)))
      .map((node) => node.textContent)
      .join('')
      .trim();
    if (text) box.setAttribute('aria-label', text);
  }
  // Wide tables scroll sideways inside a focusable wrapper, so keyboard users can scroll them
  // and the table keeps its table semantics.
  for (const table of template.content.querySelectorAll('table')) {
    const wrapper = document.createElement('div');
    wrapper.className = 'table-scroll';
    wrapper.tabIndex = 0;
    table.replaceWith(wrapper);
    wrapper.append(table);
  }
  return template.innerHTML;
});
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -- sanitised by renderMarkdown -->
  <div class="markdown" v-html="html"></div>
</template>

<style scoped>
.markdown {
  overflow-wrap: break-word;
}

.markdown :deep(:first-child) {
  margin-block-start: 0;
}

.markdown :deep(:last-child) {
  margin-block-end: 0;
}

.markdown :deep(:is(p, ul, ol, pre, blockquote)) {
  margin-block: 0 var(--mb-space-3);
}

.markdown :deep(:is(h3, h4, h5, h6)) {
  margin-block: var(--mb-space-4) var(--mb-space-2);
  font-size: var(--mb-font-size-md);
}

.markdown :deep(:is(ul, ol)) {
  padding-inline-start: var(--mb-space-6);
}

.markdown :deep(a) {
  color: var(--mb-color-link);
}

.markdown :deep(code) {
  font-family: ui-monospace, monospace;
  font-size: 0.95em;
}

.markdown :deep(pre) {
  padding: var(--mb-space-3);
  overflow-x: auto;
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-surface);
}

.markdown :deep(blockquote) {
  margin-inline: 0;
  padding-inline-start: var(--mb-space-3);
  border-inline-start: 3px solid var(--mb-color-border);
  color: var(--mb-color-text-muted);
}

.markdown :deep(.table-scroll) {
  max-inline-size: 100%;
  margin-block: 0 var(--mb-space-3);
  overflow-x: auto;
}

.markdown :deep(table) {
  border-collapse: collapse;
}

.markdown :deep(:is(th, td)) {
  padding-block: var(--mb-space-1);
  padding-inline: var(--mb-space-2);
  border: 1px solid var(--mb-color-border);
  text-align: start;
}

.markdown :deep(img) {
  max-inline-size: 100%;
}
</style>
