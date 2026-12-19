<script setup lang="ts">
import { MbButton } from '@meadowboard/ui';
import { nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue';
import { useI18n } from '../i18n/index.ts';
import MarkdownView from '../markdown/MarkdownView.vue';

/**
 * Why a proposal was made, in its proposer's words: sanitised Markdown under a "Why" label, on
 * the agent surface with its bar on the inline-start edge. A long reason shows its first six
 * lines and a "Show more" button. Focus moving into the hidden part (a link in it) shows it all,
 * so nothing focused is ever clipped.
 */
defineProps<{ source: string }>();

const { t } = useI18n();
const id = useId();
const body = ref<HTMLElement>();
const expanded = ref(false);
const overflows = ref(false);

function measure() {
  const el = body.value;
  if (!el || expanded.value) return;
  overflows.value = el.scrollHeight > el.clientHeight + 1;
}

let resizes: ResizeObserver | undefined;
onMounted(() => {
  measure();
  if (typeof ResizeObserver === 'function' && body.value) {
    resizes = new ResizeObserver(measure);
    resizes.observe(body.value);
  }
});
onBeforeUnmount(() => resizes?.disconnect());

async function onFocusIn(event: FocusEvent) {
  if (!overflows.value || expanded.value) return;
  expanded.value = true;
  // The browser scrolled to the focused element while it was clipped; once the reason is shown
  // in full, bring it into view again so focus is never hidden.
  await nextTick();
  (event.target as HTMLElement | null)?.scrollIntoView?.({ block: 'nearest' });
}
</script>

<template>
  <div class="why">
    <p :id="`${id}-label`" class="label">{{ t('proposal.why') }}</p>
    <div
      :id="`${id}-body`"
      ref="body"
      class="body"
      :class="{ clamped: !expanded }"
      translate="no"
      @focusin="onFocusIn"
    >
      <MarkdownView class="rationale" :source="source" />
    </div>
    <MbButton
      v-if="overflows"
      variant="quiet"
      size="sm"
      class="more"
      :aria-expanded="expanded ? 'true' : 'false'"
      :aria-controls="`${id}-body`"
      :aria-describedby="`${id}-label`"
      @click="expanded = !expanded"
      >{{ expanded ? t('proposal.showLess') : t('proposal.showMore') }}</MbButton
    >
  </div>
</template>

<style scoped>
.why {
  margin-block-start: var(--mb-space-2);
  padding: var(--mb-space-2) var(--mb-space-3);
  border-inline-start: 0.1875rem solid var(--mb-color-agent-line);
  border-radius: var(--mb-radius-sm);
  background: var(--mb-color-agent-soft);
}

.label {
  margin: 0 0 var(--mb-space-1);
  font-size: var(--mb-font-size-xs);
  font-weight: 600;
}

.body {
  overflow-wrap: anywhere;
}

/* Six lines of the body's own line height. */
.body.clamped {
  max-block-size: 6lh;
  overflow: hidden;
}

.more {
  margin-block-start: var(--mb-space-1);
}
</style>
