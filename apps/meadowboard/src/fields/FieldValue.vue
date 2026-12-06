<script setup lang="ts">
import { MbIcon } from '@meadowboard/ui';
import { computed } from 'vue';
import type { Field } from '../connection/config.ts';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import ActorAvatar from '../views/ActorAvatar.vue';
import { formatDay } from '../views/releases.ts';
import type { Actor } from '../workspace/index.ts';
import { isSet, valueInWords, type FieldValue } from './item-fields.ts';

/**
 * A custom field's value on a list row, a board card or in a table cell: a choice as a chip,
 * up to two choices and "+n", a person with their avatar, a checked box as a check and the
 * field's name, numbers and days formatted, text on one line and a link by its host. Nothing
 * shows for an empty value or an unchecked box. With `labelled`, screen readers hear the field's
 * name with the value, since rows and cards have no column heading.
 */
const props = defineProps<{
  field: Field;
  value: FieldValue | undefined;
  actorById: ReadonlyMap<string, Pick<Actor, 'kind' | 'display_name'>>;
  labelled?: boolean;
}>();

const i18n = useI18n();
const { t } = i18n;

/** Choices shown before "+n". */
const SHOWN_CHOICES = 2;

const listFormat = computed(
  () => new Intl.ListFormat(formattingLocale(i18n.locale.value), { type: 'conjunction' }),
);

const visible = computed(
  () => isSet(props.value) && !(props.field.type === 'checkbox' && props.value !== true),
);

const choices = computed(() => {
  const ids = Array.isArray(props.value)
    ? props.value
    : typeof props.value === 'string'
      ? [props.value]
      : [];
  return ids.map(
    (id) =>
      props.field.options.find((o) => o.id === id) ?? {
        id,
        name: t('fields.value.unknownOption'),
        color: 'gray',
      },
  );
});

const actor = computed(() =>
  props.field.type === 'actor' && typeof props.value === 'string'
    ? props.actorById.get(props.value)
    : undefined,
);

const link = computed(() => {
  if (props.field.type !== 'url' || typeof props.value !== 'string') return undefined;
  try {
    const url = new URL(props.value);
    return url.protocol === 'https:' ? { href: url.href, host: url.host } : undefined;
  } catch {
    return undefined;
  }
});

const words = computed(() =>
  valueInWords(props.field, props.value, {
    actor: (id) => props.actorById.get(id)?.display_name,
    day: (day) => formatDay(i18n, day),
    number: (n) => i18n.n(n),
    list: (values) => listFormat.value.format(values),
    yes: t('item.customFields.yes'),
    no: t('item.customFields.no'),
    unknown: t('fields.value.unknownOption'),
    someone: t('item.fields.unknownActor'),
  }),
);

const text = computed(() => {
  switch (props.field.type) {
    case 'number':
    case 'date':
      return words.value;
    case 'text':
      return String(props.value);
    default:
      return '';
  }
});
</script>

<template>
  <span v-if="visible" class="field-value" :class="`type-${field.type}`">
    <span v-if="labelled" class="mb-visually-hidden">{{
      t('fields.value.labelled', { field: field.name, value: words })
    }}</span>
    <span class="shown" :aria-hidden="labelled ? 'true' : undefined">
      <template v-if="field.type === 'select' || field.type === 'multi_select'">
        <span v-for="choice in choices.slice(0, SHOWN_CHOICES)" :key="choice.id" class="chip">
          <span
            class="swatch"
            :style="{ backgroundColor: `var(--mb-label-${choice.color})` }"
            aria-hidden="true"
          ></span>
          <span class="name" translate="no">{{ choice.name }}</span>
        </span>
        <span v-if="choices.length > SHOWN_CHOICES" class="more">{{
          t('fields.value.more', { count: choices.length - SHOWN_CHOICES })
        }}</span>
      </template>
      <span v-else-if="field.type === 'actor'" class="person">
        <ActorAvatar v-if="actor" :actor="actor" size="xs" />
        <span class="name">{{ words }}</span>
      </span>
      <span v-else-if="field.type === 'checkbox'" class="checked">
        <MbIcon name="check" />
        <span class="name" translate="no">{{ field.name }}</span>
      </span>
      <a
        v-else-if="link"
        :href="link.href"
        target="_blank"
        rel="noopener noreferrer"
        class="link"
        translate="no"
        >{{ link.host }}</a
      >
      <span v-else class="text" :translate="field.type === 'text' ? 'no' : undefined">{{
        text || words
      }}</span>
    </span>
  </span>
</template>

<style scoped>
.field-value {
  display: inline-flex;
  min-inline-size: 0;
  max-inline-size: 100%;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.shown,
.person,
.checked {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
  min-inline-size: 0;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-1);
  padding-inline: var(--mb-space-2);
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-pill);
  white-space: nowrap;
}

.swatch {
  inline-size: 0.5rem;
  block-size: 0.5rem;
  border-radius: 50%;
  forced-color-adjust: none;
}

.name,
.text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.text {
  max-inline-size: 16rem;
}

.link {
  position: relative;
  /* The pointer target stays at least 24px tall on a compact row. */
  padding-block: 0.25rem;
  white-space: nowrap;
}
</style>
