<script setup lang="ts">
/**
 * A settings page laid out with navigation to its sections: a column at the inline start on
 * wide screens, a row of links above the content when narrower. The page puts each section in
 * the default slot with an `id` from `sections` and `tabindex="-1"`; the link for the section
 * nearest the top of the screen is marked as the current location.
 */
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps<{
  /** The sections in page order: each target element's id and its translated name. */
  sections: readonly { id: string; label: string }[];
  /** The navigation's accessible name. */
  label: string;
}>();

const current = ref(props.sections[0]?.id);

/** Scrolls to a section and moves focus there, so the next Tab continues inside it. */
function jumpTo(id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true;
  target.scrollIntoView?.({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
  target.focus({ preventScroll: true });
  current.value = id;
  // A section near the end may not reach the top, so the one chosen stays current while the
  // page scrolls there.
  pinnedUntil = performance.now() + 1000;
  history.replaceState(history.state, '', `#${id}`);
}

// The section nearest the top of the screen is the current one.
let observer: IntersectionObserver | undefined;
let pinnedUntil = 0;
const visible = new Set<string>();

function observe() {
  observer?.disconnect();
  visible.clear();
  if (typeof IntersectionObserver === 'undefined') return;
  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target.id);
        else visible.delete(entry.target.id);
      }
      const first = props.sections.find((s) => visible.has(s.id));
      if (first && performance.now() > pinnedUntil) current.value = first.id;
    },
    { rootMargin: '0px 0px -60% 0px' },
  );
  for (const section of props.sections) {
    const el = document.getElementById(section.id);
    if (el) observer.observe(el);
  }
}

onMounted(async () => {
  await nextTick();
  observe();
});
// Sections can come and go (some depend on the account or the device), so watch them again.
watch(
  () => props.sections.map((s) => s.id).join(' '),
  async () => {
    if (!props.sections.some((s) => s.id === current.value)) current.value = props.sections[0]?.id;
    await nextTick();
    observe();
  },
);
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <div class="section-nav-page">
    <div class="layout">
      <nav class="section-nav" :aria-label="label">
        <ul>
          <li v-for="section in sections" :key="section.id">
            <a
              :href="`#${section.id}`"
              :aria-current="current === section.id ? 'location' : undefined"
              @click.prevent="jumpTo(section.id)"
              >{{ section.label }}</a
            >
          </li>
        </ul>
      </nav>
      <div class="content">
        <slot />
      </div>
    </div>
  </div>
</template>

<style scoped>
.section-nav-page {
  container-type: inline-size;
}

.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--mb-space-4);
}

.content {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-6);
  min-inline-size: 0;
}

.content > :slotted([tabindex='-1']) {
  scroll-margin-block-start: calc(var(--mb-top-bar-height, 0px) + var(--mb-space-4));
}

.content > :slotted([tabindex='-1']:focus) {
  outline: none;
}

.section-nav ul {
  display: flex;
  gap: var(--mb-space-1);
  margin: 0;
  padding: 0;
  overflow-x: auto;
  list-style: none;
  scrollbar-width: none;
}

.section-nav a {
  display: flex;
  align-items: center;
  box-sizing: border-box;
  min-block-size: var(--mb-control-md);
  padding-inline: var(--mb-space-3);
  border-radius: var(--mb-radius-pill);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
  font-weight: 500;
  text-decoration: none;
  white-space: nowrap;
}

@media (hover: hover) {
  .section-nav a:hover {
    background-color: var(--mb-color-hover);
    color: var(--mb-color-text);
  }
}

.section-nav a:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: calc(-1 * var(--mb-focus-ring-width));
}

/* The current section: a filled background and weight, not colour alone. */
.section-nav a[aria-current] {
  background-color: var(--mb-color-selected);
  color: var(--mb-color-text);
  font-weight: 650;
}

@container (width >= 56rem) {
  .layout {
    grid-template-columns: 12rem minmax(0, 42rem);
    gap: var(--mb-space-8);
  }

  .section-nav {
    position: sticky;
    inset-block-start: calc(var(--mb-top-bar-height, 0px) + var(--mb-space-4));
    align-self: start;
  }

  .section-nav ul {
    flex-direction: column;
    overflow: visible;
  }

  .section-nav a {
    border-radius: var(--mb-radius-sm);
  }
}

@media (forced-colors: active) {
  .section-nav a[aria-current] {
    border: 2px solid Highlight;
  }
}
</style>
