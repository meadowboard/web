<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import { singleKeyShortcuts } from '../shortcuts/state.ts';
import { compareRank, useRecords, type Item, type Project } from '../workspace/index.ts';

const props = defineProps<{ project: Project; item: Item }>();
const { t } = useI18n();
const router = useRouter();
const items = useRecords<Item>('item');

/** The items next to this one in the project's own order (rank), as on the list and board. */
const neighbours = computed(() => {
  const ordered = items.value
    .filter((i) => i.project_id === props.project.id)
    .toSorted(compareRank);
  const index = ordered.findIndex((i) => i.id === props.item.id);
  return index < 0
    ? { previous: undefined, next: undefined }
    : { previous: ordered[index - 1], next: ordered[index + 1] };
});

const displayId = (item: Item) =>
  item.number != null ? `${props.project.key}-${item.number}` : t('items.numberPending');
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
    <RouterLink v-if="neighbours.previous" class="link previous" :to="to(neighbours.previous)">
      <span class="direction">{{ t('item.pager.previous') }}</span>{{ ' ' }}
      <span class="target"
        ><span class="id" translate="no">{{ displayId(neighbours.previous) }}</span>{{ ' '
        }}<span class="title">{{ neighbours.previous.title }}</span></span
      >
    </RouterLink>
    <RouterLink v-if="neighbours.next" class="link next" :to="to(neighbours.next)">
      <span class="direction">{{ t('item.pager.next') }}</span>{{ ' ' }}
      <span class="target"
        ><span class="id" translate="no">{{ displayId(neighbours.next) }}</span>{{ ' '
        }}<span class="title">{{ neighbours.next.title }}</span></span
      >
    </RouterLink>
  </nav>
</template>

<style scoped>
.pager {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2) var(--mb-space-4);
  margin-inline-start: auto;
}

.link {
  display: inline-flex;
  flex-direction: column;
  justify-content: center;
  min-block-size: var(--mb-control-md);
  max-inline-size: 16rem;
  color: var(--mb-color-link);
}

.next {
  align-items: flex-end;
  text-align: end;
}

.direction {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.target {
  display: flex;
  gap: var(--mb-space-2);
  max-inline-size: 100%;
}

.id {
  flex: none;
  font-family: ui-monospace, monospace;
}

.title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* On a phone the pager takes its own row: previous at the start, next at the end, each in half
   the width with its title cut short. */
@media (width < 40rem) {
  .pager {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    inline-size: 100%;
    margin-inline-start: 0;
  }

  .link {
    max-inline-size: none;
    min-inline-size: 0;
  }

  .next {
    grid-column: 2;
  }

  .target {
    min-inline-size: 0;
  }
}

.link:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}
</style>
