<script setup lang="ts">
import { announce, MbButton } from '@meadowboard/ui';
import { computed, nextTick, ref, useId, watch } from 'vue';
import {
  listItemAccess,
  submitItemAccess,
  type ItemAccessEntry,
} from '../connection/item-access.ts';
import { useI18n } from '../i18n/index.ts';
import { useRecords, type Actor, type Item } from '../workspace/index.ts';
import { isKnownKind } from './actors.ts';

/**
 * Who was given access to a confidential or embargoed item, with a way to give more people
 * access and to take it away. Grants live on the server only, so this needs a signed-in account.
 */
const props = defineProps<{ item: Item; readOnly?: boolean }>();
const { t, locale } = useI18n();
const id = useId();

const entries = ref<ItemAccessEntry[] | undefined>();
const loadFailed = ref(false);
const problem = ref<string>();
const busy = ref(false);

const collator = computed(() => new Intl.Collator(locale.value));
const sorted = computed(() =>
  (entries.value ?? []).toSorted((a, b) => collator.value.compare(a.display_name, b.display_name)),
);

async function load(itemId = props.item.id) {
  const result = await listItemAccess(itemId);
  // The page may have moved on to another item meanwhile.
  if (itemId !== props.item.id) return;
  loadFailed.value = !Array.isArray(result);
  entries.value = Array.isArray(result) ? result : undefined;
}
watch(
  () => props.item.id,
  (itemId) => {
    entries.value = undefined;
    loadFailed.value = false;
    problem.value = undefined;
    void load(itemId);
  },
  { immediate: true },
);

const actors = useRecords<Actor>('actor');
/** Everyone who can be given access: not the ones who have it, nor the creator or assignee. */
const candidates = computed(() => {
  const taken = new Set((entries.value ?? []).map((e) => e.id));
  if (props.item.assignee_actor_id) taken.add(props.item.assignee_actor_id);
  return actors.value
    .filter((actor) => isKnownKind(actor.kind) && !actor.erased && !taken.has(actor.id))
    .toSorted((a, b) => collator.value.compare(a.display_name, b.display_name));
});
const adding = ref('');

const REASONS: Record<string, string> = {
  'item.confidential_not_allowed': 'item.access.error.notAllowed',
  'permission.denied': 'item.access.error.permission',
  'actor.not_found': 'item.access.error.gone',
  'problem.unreachable': 'item.access.error.unreachable',
};
const reasonText = (key: string) => t(REASONS[key] ?? 'item.access.error.failed');

async function grant() {
  const actor = candidates.value.find((a) => a.id === adding.value);
  if (!actor || busy.value) return;
  problem.value = undefined;
  busy.value = true;
  const result = await submitItemAccess('grantItemAccess', props.item.id, actor.id);
  busy.value = false;
  if (result.kind === 'rejected') {
    problem.value = reasonText(result.reasonKey);
    return;
  }
  adding.value = '';
  announce(t('item.access.granted', { name: actor.display_name }));
  await load();
}

const list = ref<HTMLElement>();
const addSelect = ref<HTMLSelectElement>();

async function revoke(entry: ItemAccessEntry) {
  if (busy.value) return;
  problem.value = undefined;
  busy.value = true;
  const index = sorted.value.findIndex((e) => e.id === entry.id);
  const result = await submitItemAccess('revokeItemAccess', props.item.id, entry.id);
  busy.value = false;
  if (result.kind === 'rejected') {
    problem.value = reasonText(result.reasonKey);
    return;
  }
  announce(t('item.access.revoked', { name: entry.display_name }));
  await load();
  // Focus the next person's Remove button, or the picker when none is left.
  await nextTick();
  const buttons = list.value?.querySelectorAll<HTMLElement>('button');
  const target = buttons?.[Math.min(index, buttons.length - 1)];
  (target ?? addSelect.value)?.focus();
}
</script>

<template>
  <section class="access" :aria-labelledby="`${id}-heading`">
    <h3 :id="`${id}-heading`">{{ t('item.access.heading') }}</h3>
    <p class="help">{{ t('item.access.help') }}</p>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    <p v-if="loadFailed" class="help">{{ t('item.access.loadFailed') }}</p>
    <template v-else-if="entries">
      <p v-if="sorted.length === 0" class="help">{{ t('item.access.none') }}</p>
      <ul v-else ref="list" class="list" :aria-labelledby="`${id}-heading`">
        <li v-for="entry in sorted" :key="entry.id" class="entry">
          <span class="name">
            {{ entry.display_name }}
            <span v-if="entry.kind !== 'human' && isKnownKind(entry.kind)" class="kind">{{
              t(`item.access.kind.${entry.kind}`)
            }}</span>
          </span>
          <MbButton v-if="!readOnly" variant="secondary" :disabled="busy" @click="revoke(entry)">
            {{ t('item.access.remove') }}
            <span class="mb-visually-hidden">{{ entry.display_name }}</span>
          </MbButton>
        </li>
      </ul>
      <form v-if="!readOnly && candidates.length > 0" class="add" @submit.prevent="grant">
        <label :for="`${id}-add`">{{ t('item.access.addLabel') }}</label>
        <div class="add-row">
          <select :id="`${id}-add`" ref="addSelect" v-model="adding">
            <option value="" disabled>{{ t('item.access.choose') }}</option>
            <option v-for="actor in candidates" :key="actor.id" :value="actor.id">
              {{
                actor.kind === 'human'
                  ? actor.display_name
                  : t('item.access.actorOption', {
                      name: actor.display_name,
                      kind: t(`item.access.kind.${actor.kind}`),
                    })
              }}
            </option>
          </select>
          <MbButton type="submit" variant="secondary" :disabled="busy || !adding">{{
            t('item.access.add')
          }}</MbButton>
        </div>
      </form>
    </template>
  </section>
</template>

<style scoped>
.access {
  display: grid;
  gap: var(--mb-space-2);
}

.access h3 {
  margin: 0;
  font-size: var(--mb-font-size-sm);
}

.help {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.problem {
  margin: 0;
  padding-inline-start: var(--mb-space-3);
  border-inline-start: 3px solid var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
  border-block-start: 1px solid var(--mb-color-hairline);
}

.entry {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-1) var(--mb-space-2);
  padding-block: var(--mb-space-1);
  border-block-end: 1px solid var(--mb-color-hairline);
}

.name {
  min-inline-size: 0;
  overflow-wrap: anywhere;
}

.kind {
  margin-inline-start: var(--mb-space-1);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.add {
  display: grid;
  gap: var(--mb-space-1);
}

.add label {
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

.add-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
}

.add select {
  flex: 1 1 10rem;
  min-inline-size: 0;
}

.add select:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}
</style>
