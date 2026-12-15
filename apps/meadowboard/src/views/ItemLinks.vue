<script setup lang="ts">
import {
  announce,
  MbButton,
  MbIconButton,
  MbCombobox,
  MbIcon,
  type ComboboxOption,
} from '@meadowboard/ui';
import { computed, nextTick, ref, useId } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from '../i18n/index.ts';
import {
  useEngine,
  useRecords,
  type Item,
  type ItemLink,
  type Project,
} from '../workspace/index.ts';

const props = defineProps<{ item: Item; readOnly: boolean }>();
const { t } = useI18n();
const engine = useEngine();

const links = useRecords<ItemLink>('item_link');
const items = useRecords<Item>('item');
const projects = useRecords<Project>('project');

/** How a link reads from this item's side. */
const RELATIONS = ['blocks', 'blocked_by', 'relates', 'duplicates', 'duplicated_by'] as const;
type Relation = (typeof RELATIONS)[number];

const itemsById = computed(() => new Map(items.value.map((i) => [i.id, i])));
const projectsById = computed(() => new Map(projects.value.map((p) => [p.id, p])));

function reference(item: Item): string | undefined {
  const project = projectsById.value.get(item.project_id);
  return project && item.number != null ? `${project.key}-${item.number}` : undefined;
}

interface Row {
  link: ItemLink;
  other: Item;
}

/** This item's links by relation, skipping links to items this client can't see. */
const groups = computed(() => {
  const byRelation = new Map<Relation, Row[]>(RELATIONS.map((r) => [r, []]));
  for (const link of links.value) {
    const outgoing = link.from_item_id === props.item.id;
    if (!outgoing && link.to_item_id !== props.item.id) continue;
    const other = itemsById.value.get(outgoing ? link.to_item_id : link.from_item_id);
    if (!other) continue;
    const relation: Relation =
      link.kind === 'relates'
        ? 'relates'
        : link.kind === 'blocks'
          ? outgoing
            ? 'blocks'
            : 'blocked_by'
          : outgoing
            ? 'duplicates'
            : 'duplicated_by';
    byRelation.get(relation)!.push({ link, other });
  }
  return RELATIONS.map((relation) => ({ relation, rows: byRelation.get(relation)! })).filter(
    (group) => group.rows.length > 0,
  );
});

const section = ref<HTMLElement>();
const headingId = useId();
const relationId = useId();
const relation = ref<Relation>('relates');
const target = ref('');
const targetError = ref<string>();

/** At most this many suggestions, so the list stays short enough to scan. */
const MAX_SUGGESTIONS = 8;

/** Items to link to: references that start with the text first, then titles that contain it. */
const suggestions = computed<ComboboxOption[]>(() => {
  const needle = target.value.trim().toLocaleLowerCase();
  if (!needle) return [];
  const candidates = items.value.flatMap((other) => {
    const ref = reference(other);
    if (!ref || other.id === props.item.id) return [];
    const byRef = ref.toLocaleLowerCase().startsWith(needle);
    if (!byRef && !other.title.toLocaleLowerCase().includes(needle)) return [];
    return [{ other, ref, byRef }];
  });
  return candidates
    .toSorted(
      (a, b) =>
        Number(b.byRef) - Number(a.byRef) ||
        a.ref.localeCompare(b.ref, undefined, { numeric: true }),
    )
    .slice(0, MAX_SUGGESTIONS)
    .map(({ other, ref }) => ({ id: other.id, label: ref, description: other.title }));
});

function pick(id: string) {
  const other = itemsById.value.get(id);
  const ref = other && reference(other);
  if (!ref) return;
  target.value = ref;
  targetError.value = undefined;
}

/** The add form stays folded behind one button until someone wants to add a link. */
const adding = ref(false);
/** With no links and no form open, the section is just its Add link button. */
const compact = computed(() => !props.readOnly && !adding.value && groups.value.length === 0);
async function startAdding() {
  adding.value = true;
  await nextTick();
  document.getElementById(relationId)?.focus();
}
async function stopAdding() {
  adding.value = false;
  target.value = '';
  targetError.value = undefined;
  await nextTick();
  section.value?.querySelector<HTMLElement>('[data-link-start]')?.focus();
}

async function add() {
  const wanted = target.value.trim().toUpperCase();
  const other = items.value.find((i) => reference(i)?.toUpperCase() === wanted);
  targetError.value =
    wanted.length === 0
      ? t('links.error.required')
      : !other
        ? t('links.error.notFound', { reference: wanted })
        : other.id === props.item.id
          ? t('links.error.self')
          : undefined;
  if (targetError.value || !other) {
    section.value?.querySelector<HTMLElement>('form input')?.focus();
    return;
  }
  const reversed = relation.value === 'blocked_by' || relation.value === 'duplicated_by';
  const kind =
    relation.value === 'blocked_by'
      ? 'blocks'
      : relation.value === 'duplicated_by'
        ? 'duplicates'
        : relation.value;
  await engine.mutate('linkItems', {
    from_item_id: reversed ? other.id : props.item.id,
    to_item_id: reversed ? props.item.id : other.id,
    kind,
  });
  target.value = '';
  announce(
    t('links.added', { relation: t(`links.relation.${relation.value}`), title: other.title }),
  );
}

async function remove(row: Row) {
  const all = groups.value.flatMap((g) => g.rows);
  const index = all.indexOf(row);
  await engine.mutate('unlinkItems', {
    from_item_id: row.link.from_item_id,
    to_item_id: row.link.to_item_id,
    kind: row.link.kind,
  });
  announce(t('links.removed', { title: row.other.title }));
  // Focus the next link's Remove button, or the open form's item field or Add link when none is left.
  await nextTick();
  const buttons = section.value?.querySelectorAll<HTMLElement>('[data-link-remove]');
  (
    buttons?.[Math.min(index, buttons.length - 1)] ??
    section.value?.querySelector<HTMLElement>('form input, [data-link-start]')
  )?.focus();
}
</script>

<template>
  <section
    ref="section"
    class="links"
    :class="{ compact }"
    :aria-labelledby="compact ? undefined : headingId"
  >
    <div class="head">
      <h2 v-if="!compact" :id="headingId">{{ t('links.heading') }}</h2>
      <MbButton v-if="!readOnly && !adding" variant="quiet" data-link-start @click="startAdding">
        <MbIcon name="plus" />
        {{ t('links.add') }}
      </MbButton>
    </div>
    <p v-if="groups.length === 0 && !compact" class="empty">{{ t('links.empty') }}</p>
    <template v-for="group in groups" :key="group.relation">
      <h3>{{ t(`links.relation.${group.relation}`) }}</h3>
      <ul class="list">
        <li v-for="row in group.rows" :key="row.link.id" class="link">
          <span class="target">
            <span v-if="reference(row.other)" class="reference" translate="no">{{
              reference(row.other)
            }}</span
            >{{ ' ' }}
            <RouterLink
              v-if="projectsById.get(row.other.project_id)"
              :to="{
                name: 'item',
                params: {
                  projectKey: projectsById.get(row.other.project_id)!.key,
                  itemId: row.other.id,
                },
              }"
              >{{ row.other.title }}</RouterLink
            >
            <span v-else>{{ row.other.title }}</span>
          </span>
          <MbIconButton
            v-if="!readOnly"
            icon="close"
            size="sm"
            :label="t('links.removeLabel', { title: row.other.title })"
            data-link-remove
            @click="remove(row)"
          />
        </li>
      </ul>
    </template>
    <form v-if="!readOnly && adding" class="add" novalidate @submit.prevent="add">
      <div class="field">
        <label :for="relationId">{{ t('links.field.relation') }}</label>
        <select :id="relationId" v-model="relation">
          <option v-for="option in RELATIONS" :key="option" :value="option">
            {{ t(`links.relation.${option}`) }}
          </option>
        </select>
      </div>
      <div class="target-field">
        <MbCombobox
          v-model="target"
          :label="t('links.field.item')"
          :description="t('links.field.itemHelp')"
          :error="targetError"
          :options="suggestions"
          @select="pick"
        />
      </div>
      <div>
        <MbButton type="submit" variant="secondary">{{ t('links.add') }}</MbButton>
      </div>
      <div>
        <MbButton variant="quiet" @click="stopAdding">{{ t('links.cancel') }}</MbButton>
      </div>
    </form>
  </section>
</template>

<style scoped>
.links {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-3);
}

.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-3);
}

.links h2 {
  margin: 0;
  font-size: var(--mb-font-size-lg);
}

.links h3 {
  margin: 0;
  font-size: var(--mb-font-size-md);
}

.empty {
  margin: 0;
  color: var(--mb-color-text-muted);
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.link {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-2) var(--mb-space-3);
  padding-block: var(--mb-space-1);
}

.target {
  min-inline-size: 0;
  overflow-wrap: anywhere;
}

.target a {
  color: var(--mb-color-link);
}

.reference {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.add {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--mb-space-3);
}

.field {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
}

.field label {
  font-weight: 600;
}

.field select {
  box-sizing: border-box;
  min-block-size: var(--mb-control-md);
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-bg);
  color: var(--mb-color-text);
  font: inherit;
}

.target-field {
  flex: 1 1 12rem;
}

/* On a phone the relation takes a row of its own; the item and the button share the next, as
   with the parent item. */
@container item-page (width < 40rem) {
  .add > .field {
    flex: 1 1 100%;
  }

  .target-field {
    flex-basis: 0;
    min-inline-size: 0;
  }
}
</style>
