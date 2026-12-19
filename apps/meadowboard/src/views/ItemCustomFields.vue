<script setup lang="ts">
import { announce } from '@meadowboard/ui';
import { computed, ref, useId, watch } from 'vue';
import { appName, listApps, type AppCustomField, type InstalledApp } from '../connection/apps.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { useI18n } from '../i18n/index.ts';
import { useEngine, type Item } from '../workspace/index.ts';

/**
 * The fields installed apps add to items (specs/app-manifest.md), one group per app, and any
 * stored values that no installed app declares any more, read-only.
 */
const props = defineProps<{ item: Item; readOnly?: boolean }>();
const { t, locale } = useI18n();
const engine = useEngine();
const id = useId();

type Value = string | number | boolean | null;

const apps = ref<InstalledApp[]>([]);
watch(
  [() => props.item.id, locale],
  async () => {
    apps.value = (await listApps(fetch, formattingLocale(locale.value))) ?? [];
  },
  { immediate: true },
);

/** Names a field the app gave no label: storage_path → Storage path. */
function fieldName(key: string): string {
  const words = key.replaceAll('_', ' ').trim();
  return words.charAt(0).toLocaleUpperCase() + words.slice(1);
}

const groups = computed(() =>
  apps.value
    .filter((app) => (app.custom_fields ?? []).length > 0)
    .map((app) => ({ app: app.manifest_id, name: appName(app), fields: app.custom_fields })),
);

/** Values whose app isn't installed or no longer declares the field. */
const leftovers = computed(() => {
  const declared = new Set(
    apps.value.flatMap((app) =>
      (app.custom_fields ?? []).map((field) => `${app.manifest_id}\u0000${field.key}`),
    ),
  );
  // The workspace's own fields are shown by ItemFields.
  return Object.entries(props.item.custom_fields ?? {})
    .filter(([app]) => app !== 'workspace')
    .flatMap(([app, values]) =>
      Object.entries(values)
        .filter(([key, value]) => value !== null && !declared.has(`${app}\u0000${key}`))
        .map(([key, value]) => ({ app, key, value })),
    );
});

/** The app's label for a field, unless it is only the key again. */
const label = (field: AppCustomField) =>
  field.label?.trim() && field.label !== field.key ? field.label : fieldName(field.key);

/** An installed app's name, or the manifest id of one that was removed. */
const leftoverApp = (manifestId: string) => {
  const app = apps.value.find((a) => a.manifest_id === manifestId);
  return app ? appName(app) : manifestId;
};

const valueOf = (app: string, key: string): Value => props.item.custom_fields?.[app]?.[key] ?? null;

const error = ref<{ app: string; key: string }>();

function base(): { base?: Record<string, unknown> } {
  const confirmed = engine.getConfirmed('item', props.item.id);
  return typeof confirmed?.version === 'number'
    ? { base: { item_version: confirmed.version } }
    : {};
}

/** Reads an input as the field's type; undefined when the input isn't valid. */
function parse(
  field: AppCustomField,
  input: HTMLInputElement | HTMLSelectElement,
): Value | undefined {
  if (field.type === 'boolean') return (input as HTMLInputElement).checked;
  const raw = input.value.trim();
  if (raw === '') return null;
  if (field.type === 'number') {
    const n = Number(raw);
    return Number.isFinite(n) && !(input as HTMLInputElement).validity.badInput ? n : undefined;
  }
  if (field.type === 'url') {
    try {
      return new URL(raw).protocol === 'https:' && raw.length <= 2048 ? raw : undefined;
    } catch {
      return undefined;
    }
  }
  if (field.type === 'string' && raw.length > 2000) return undefined;
  return raw;
}

async function change(app: string, field: AppCustomField, event: Event) {
  const input = event.target as HTMLInputElement | HTMLSelectElement;
  const value = parse(field, input);
  if (value === undefined) {
    error.value = { app, key: field.key };
    return;
  }
  error.value = undefined;
  if (valueOf(app, field.key) === value) return;
  await engine.mutate(
    'setCustomFieldValue',
    { item_id: props.item.id, app, key: field.key, value },
    base(),
  );
  const name = label(field);
  announce(
    value === null
      ? t('item.customFields.cleared', { field: name })
      : t('item.customFields.set', { field: name }),
  );
}

const inputType = (field: AppCustomField) =>
  ({ number: 'number', date: 'date', url: 'url' })[field.type as string] ?? 'text';
const errorText = (field: AppCustomField) =>
  t(
    field.type === 'number'
      ? 'item.customFields.invalidNumber'
      : field.type === 'url'
        ? 'item.customFields.invalidUrl'
        : 'item.customFields.invalidText',
  );
const shown = (value: Value) =>
  typeof value === 'boolean'
    ? t(value ? 'item.customFields.yes' : 'item.customFields.no')
    : String(value);
</script>

<template>
  <fieldset v-for="group in groups" :key="group.app" class="custom-fields">
    <legend>{{ t('item.customFields.heading', { app: group.name }) }}</legend>
    <template v-for="field in group.fields" :key="field.key">
      <div v-if="field.type === 'boolean'" class="choice">
        <input
          :id="`${id}-${group.app}-${field.key}`"
          type="checkbox"
          :checked="valueOf(group.app, field.key) === true"
          :disabled="readOnly"
          @change="change(group.app, field, $event)"
        />
        <label :for="`${id}-${group.app}-${field.key}`">{{ label(field) }}</label>
      </div>
      <div v-else class="field">
        <label :for="`${id}-${group.app}-${field.key}`">{{ label(field) }}</label>
        <select
          v-if="field.type === 'enum'"
          :id="`${id}-${group.app}-${field.key}`"
          :value="valueOf(group.app, field.key) ?? ''"
          :disabled="readOnly"
          @change="change(group.app, field, $event)"
        >
          <option value="">{{ t('item.customFields.notSet') }}</option>
          <option v-for="option in field.options ?? []" :key="option.value" :value="option.value">
            {{ option.label?.trim() || option.value }}
          </option>
        </select>
        <input
          v-else
          :id="`${id}-${group.app}-${field.key}`"
          :type="inputType(field)"
          :inputmode="field.type === 'number' ? 'decimal' : undefined"
          :autocapitalize="field.type === 'string' ? 'sentences' : 'off'"
          enterkeyhint="done"
          :step="field.type === 'number' ? 'any' : undefined"
          :value="valueOf(group.app, field.key) ?? ''"
          :disabled="readOnly"
          :aria-invalid="(error?.app === group.app && error?.key === field.key) || undefined"
          :aria-describedby="
            error?.app === group.app && error?.key === field.key
              ? `${id}-${group.app}-${field.key}-error`
              : undefined
          "
          @change="change(group.app, field, $event)"
        />
        <p
          v-if="error?.app === group.app && error?.key === field.key"
          :id="`${id}-${group.app}-${field.key}-error`"
          class="field-error"
        >
          {{ errorText(field) }}
        </p>
      </div>
    </template>
  </fieldset>
  <section
    v-if="leftovers.length > 0"
    class="custom-leftovers"
    :aria-labelledby="`${id}-leftovers`"
  >
    <h3 :id="`${id}-leftovers`">{{ t('item.customFields.leftoversHeading') }}</h3>
    <p class="help">{{ t('item.customFields.leftoversHelp') }}</p>
    <dl>
      <div v-for="value in leftovers" :key="`${value.app}/${value.key}`">
        <dt>
          {{
            t('item.customFields.leftoverName', {
              app: leftoverApp(value.app),
              field: fieldName(value.key),
            })
          }}
        </dt>
        <dd>{{ shown(value.value) }}</dd>
      </div>
    </dl>
  </section>
</template>

<style scoped>
.custom-fields {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-3);
  margin: 0;
  padding: 0;
  border: 0;
}

.custom-fields legend {
  margin-block-end: var(--mb-space-1);
  padding: 0;
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

.field {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-1);
}

.field label {
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
}

.field select,
.field input {
  box-sizing: border-box;
  inline-size: 100%;
  min-block-size: var(--mb-control-md);
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-3);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
  background-color: var(--mb-color-raised);
  color: var(--mb-color-text);
  font: inherit;
}

.field select:focus-visible,
.field input:focus-visible {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.choice {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: var(--mb-control-md);
}

.choice input {
  inline-size: 1.25rem;
  block-size: 1.25rem;
  margin: 0;
  accent-color: var(--mb-color-accent);
}

.choice label {
  display: inline-flex;
  flex: 1;
  align-items: center;
  min-block-size: var(--mb-control-md);
}

.field-error {
  margin: 0;
  color: var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
}

.custom-leftovers {
  display: grid;
  gap: var(--mb-space-1);
}

.custom-leftovers h3 {
  margin: 0;
  font-size: var(--mb-font-size-sm);
}

.help {
  margin: 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.custom-leftovers dl {
  margin: 0;
}

.custom-leftovers dl > div {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-2);
  font-size: var(--mb-font-size-sm);
}

.custom-leftovers dt {
  font-weight: 600;
}

.custom-leftovers dd {
  margin: 0;
  overflow-wrap: anywhere;
}
</style>
