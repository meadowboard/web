<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import {
  useRecords,
  type Actor,
  type Item,
  type Label,
  type Proposal,
  type Status,
} from '../workspace/index.ts';
import { statusName } from './status-name.ts';

/**
 * What a proposal would change, one line per field: the field, the value now (struck through)
 * and the proposed value. Screen readers get each line as one sentence ("Status: In progress to
 * Done"). Mutations it doesn't know show nothing; the proposal's summary still names them.
 */
const props = defineProps<{
  proposal: Proposal;
  /**
   * Lets the reviewer leave out some of the fields a field update would change: each line gets
   * a checkbox, and `excluded` holds the fields unchecked.
   */
  selectable?: boolean;
}>();
const excluded = defineModel<string[]>('excluded', { default: () => [] });

const i18n = useI18n();
const { t } = i18n;
const items = useRecords<Item>('item');
const statuses = useRecords<Status>('status');
const actors = useRecords<Actor>('actor');
const labels = useRecords<Label>('label');

interface ChangeLine {
  /** The field's key in the args, for lines of a field update. */
  key?: string;
  field: string;
  /** The value now, or undefined when the field is empty or the change only adds. */
  from?: string;
  /** The proposed value, or undefined when it clears the field or only removes. */
  to?: string;
}

const str = (value: unknown) => (typeof value === 'string' ? value : undefined);

function dayName(value: unknown): string | undefined {
  const day = str(value);
  if (!day) return undefined;
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat(formattingLocale(i18n.locale.value), {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(date);
}

const lines = computed<ChangeLine[]>(() => {
  const { name, args } = props.proposal.mutation as {
    name: string;
    args: Record<string, unknown>;
  };
  const item = items.value.find((i) => i.id === props.proposal.item_id);
  const status = (id: unknown) =>
    str(id)
      ? statusName(
          i18n,
          statuses.value.find((s) => s.id === id),
        )
      : undefined;
  const actor = (id: unknown) =>
    str(id)
      ? (actors.value.find((a) => a.id === id)?.display_name ?? t('inbox.someone'))
      : undefined;
  const label = (id: unknown) => labels.value.find((l) => l.id === id)?.name;
  const priority = (value: unknown) =>
    typeof value === 'number' ? t('items.priority', { priority: String(value) }) : undefined;

  switch (name) {
    case 'createItem':
      return str(args.title) ? [{ field: t('item.field.title'), to: str(args.title) }] : [];
    case 'setStatus':
      return [
        {
          field: t('item.field.status'),
          from: status(item?.status_id),
          to: status(args.status_id),
        },
      ];
    case 'assign':
      return [
        {
          field: t('item.field.assignee'),
          from: actor(item?.assignee_actor_id),
          to: actor(args.assignee_actor_id),
        },
      ];
    case 'addLabel':
      return label(args.label_id)
        ? [{ field: t('item.field.labels'), to: label(args.label_id) }]
        : [];
    case 'removeLabel':
      return label(args.label_id)
        ? [{ field: t('item.field.labels'), from: label(args.label_id) }]
        : [];
    case 'updateItemFields': {
      const fields = (args.fields ?? {}) as Record<string, unknown>;
      const out: ChangeLine[] = [];
      if ('title' in fields)
        out.push({
          key: 'title',
          field: t('item.field.title'),
          from: item?.title,
          to: str(fields.title),
        });
      if ('priority' in fields)
        out.push({
          key: 'priority',
          field: t('item.field.priority'),
          from: priority(item?.priority),
          to: priority(fields.priority),
        });
      if ('due_on' in fields)
        out.push({
          key: 'due_on',
          field: t('item.field.due'),
          from: dayName(item?.due_on),
          to: dayName(fields.due_on),
        });
      return out;
    }
    default:
      return [];
  }
});

/** Whether each line gets a checkbox: only for a field update that changes more than one field. */
const choosing = computed(
  () => props.selectable === true && lines.value.length > 1 && lines.value.every((l) => l.key),
);

function sentence(line: ChangeLine): string {
  return t('inbox.review.changeLine', {
    field: line.field,
    from: line.from ?? '',
    to: line.to ?? '',
    kind:
      line.from !== undefined && line.to !== undefined
        ? 'change'
        : line.to !== undefined
          ? 'set'
          : 'clear',
  });
}

function toggle(key: string, checked: boolean) {
  excluded.value = checked
    ? excluded.value.filter((k) => k !== key)
    : [...excluded.value.filter((k) => k !== key), key];
}
</script>

<template>
  <ul v-if="lines.length > 0" class="changes" :class="{ choosing }">
    <li v-for="line in lines" :key="line.field">
      <label v-if="choosing" class="include">
        <input
          type="checkbox"
          :checked="!excluded.includes(line.key!)"
          @change="toggle(line.key!, ($event.target as HTMLInputElement).checked)"
        />
        <span class="mb-visually-hidden">{{
          t('inbox.review.include', { change: sentence(line) })
        }}</span>
        <span class="line" aria-hidden="true">
          <span class="field">{{ line.field }}</span>
          <del v-if="line.from !== undefined">{{ line.from }}</del>
          <span v-if="line.from !== undefined && line.to !== undefined" class="arrow">→</span>
          <ins v-if="line.to !== undefined">{{ line.to }}</ins>
        </span>
      </label>
      <template v-else>
        <span class="mb-visually-hidden">{{ sentence(line) }}</span>
        <span class="line" aria-hidden="true">
          <span class="field">{{ line.field }}</span>
          <del v-if="line.from !== undefined">{{ line.from }}</del>
          <span v-if="line.from !== undefined && line.to !== undefined" class="arrow">→</span>
          <ins v-if="line.to !== undefined">{{ line.to }}</ins>
        </span>
      </template>
    </li>
  </ul>
</template>

<style scoped>
.changes {
  display: grid;
  gap: var(--mb-space-1);
  margin: var(--mb-space-2) 0 0;
  padding: 0;
  list-style: none;
  font-size: var(--mb-font-size-sm);
}

/* The whole line toggles its checkbox; the line is at least 24px tall. */
.include {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: 1.5rem;
  cursor: pointer;
}

.include input {
  flex: none;
  inline-size: 1.125rem;
  block-size: 1.125rem;
  margin: 0;
  accent-color: var(--mb-color-accent);
}

.line {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--mb-space-1) var(--mb-space-2);
}

.field {
  min-inline-size: 6rem;
  color: var(--mb-color-text-muted);
}

del,
ins {
  padding-inline: var(--mb-space-1);
  border-radius: var(--mb-radius-sm);
  overflow-wrap: anywhere;
}

del {
  border: 1px solid var(--mb-color-border);
  color: var(--mb-color-text-muted);
}

ins {
  border: 1px dashed var(--mb-color-accent);
  color: var(--mb-color-text);
  text-decoration: none;
}

/* The arrow points along the reading direction. */
.arrow:dir(rtl) {
  display: inline-block;
  transform: scaleX(-1);
}
</style>
