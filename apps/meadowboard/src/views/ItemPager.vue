<script setup lang="ts">
import { MbIcon, MbTooltip } from '@meadowboard/ui';
import { computed, onBeforeUnmount, onMounted } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { singleKeyShortcuts } from '../shortcuts/state.ts';
import { compareRank, useRecords, type Item, type Project } from '../workspace/index.ts';

const props = defineProps<{ project: Project; item: Item }>();
const { t, n } = useI18n();
const router = useRouter();
const items = useRecords<Item>('item');

/** The items next to this one in the project's own order (rank), as on the list and board. */
const neighbours = computed(() => {
  const ordered = items.value
    .filter((i) => i.project_id === props.project.id)
    .toSorted(compareRank);
  const index = ordered.findIndex((i) => i.id === props.item.id);
  return index < 0
    ? { previous: undefined, next: undefined, index, total: ordered.length }
    : { previous: ordered[index - 1], next: ordered[index + 1], index, total: ordered.length };
});

const displayId = (item: Item) =>
  item.number != null ? `${props.project.key}-${item.number}` : t('items.numberPending');
const name = (direction: 'previous' | 'next', item: Item) =>
  t(`item.pager.${direction}Item`, { id: displayId(item), title: item.title });
const to = (item: Item) => ({
  name: 'item',
  params: { projectKey: props.project.key, itemId: item.id },
});

/**
 * J and K go to the next and previous item, as they move through a list. Fields, dialogs, menus
 * and pickers keep their own keys.
 */
function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.repeat || !singleKeyShortcuts.value) return;
  if (event.key !== 'j' && event.key !== 'k') return;
  const target = event.target as HTMLElement | null;
  if (target?.closest('input, textarea, select, [contenteditable], dialog, [role="dialog"]'))
    return;
  if (document.querySelector('dialog[open], [role="menu"], [popover]:popover-open')) return;
  const item = event.key === 'j' ? neighbours.value.next : neighbours.value.previous;
  if (!item) return;
  event.preventDefault();
  void router.push(to(item));
}
onMounted(() => document.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown));
</script>

<template>
  <nav
    v-if="neighbours.previous || neighbours.next"
    class="pager"
    :aria-label="t('item.pager.label')"
  >
    <span class="position">{{
      t('item.pager.position', { index: n(neighbours.index + 1), total: n(neighbours.total) })
    }}</span>
    <template v-for="direction in ['previous', 'next'] as const" :key="direction">
      <MbTooltip
        v-if="neighbours[direction]"
        :text="name(direction, neighbours[direction]!)"
        mode="label"
        :keys="[[direction === 'previous' ? 'K' : 'J']]"
      >
        <RouterLink
          :class="['link', direction]"
          :to="to(neighbours[direction]!)"
          :aria-label="name(direction, neighbours[direction]!)"
          :aria-keyshortcuts="direction === 'previous' ? 'K' : 'J'"
        >
          <MbIcon :name="direction === 'previous' ? 'arrow-up' : 'arrow-down'" />
        </RouterLink>
      </MbTooltip>
      <!-- The missing end keeps its place, so the other arrow does not jump. -->
      <span v-else :class="['link', 'none', direction]" aria-hidden="true">
        <MbIcon :name="direction === 'previous' ? 'arrow-up' : 'arrow-down'" />
      </span>
    </template>
  </nav>
</template>

<style scoped>
.pager {
  display: flex;
  flex: none;
  align-items: center;
  gap: var(--mb-space-1);
}

.position {
  margin-inline-end: var(--mb-space-1);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* On a phone the breadcrumb needs the room; the arrows stay. */
@media (width < 40rem) {
  .position {
    display: none;
  }
}

.link {
  --mb-icon-size: 1rem;

  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  inline-size: var(--mb-control-md);
  block-size: var(--mb-control-md);
  border-radius: var(--mb-radius-pill);
  color: var(--mb-color-text-muted);
  -webkit-tap-highlight-color: transparent;
  touch-action: manipulation;
}

@media (hover: hover) {
  a.link:hover {
    background-color: var(--mb-color-hover);
    color: var(--mb-color-text);
  }
}

.none {
  opacity: 0.4;
}

.link:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

@media (forced-colors: active) {
  .none {
    color: GrayText;
    opacity: 1;
  }
}
</style>
