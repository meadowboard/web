<script setup lang="ts">
import { useId } from 'vue';

/**
 * An on/off switch: a native checkbox with the switch role, so it toggles with Space, works in
 * forms and is announced as "on" or "off". Use it for settings that take effect at once; use a
 * checkbox for choices that are saved with a form.
 */
const props = withDefaults(
  defineProps<{
    /** The visible name, already translated. */
    label: string;
    /** Hides the name visually; it is still the switch's accessible name. */
    labelHidden?: boolean;
    /** Help under the name, already translated; read as the switch's description. */
    description?: string;
    /**
     * The state in words beside the switch, already translated ("On", "Off"), for places where
     * the track alone is too quiet. Hidden from assistive technology, which announces the state.
     */
    stateLabels?: { on: string; off: string };
    /** Can't be changed; the switch leaves the tab order. */
    disabled?: boolean;
  }>(),
  { labelHidden: false, disabled: false },
);

const checked = defineModel<boolean>({ required: true });
const id = useId();
const descriptionId = `${id}-description`;
</script>

<template>
  <div class="mb-switch" :class="{ 'mb-switch--disabled': props.disabled }">
    <label class="mb-switch__control">
      <span class="mb-switch__track" aria-hidden="true"><span class="mb-switch__thumb" /></span>
      <input
        v-model="checked"
        type="checkbox"
        role="switch"
        class="mb-switch__input"
        :disabled="disabled"
        :aria-describedby="description ? descriptionId : undefined"
      />
      <span class="mb-switch__label" :class="{ 'mb-visually-hidden': labelHidden }">{{
        label
      }}</span>
      <span v-if="stateLabels" class="mb-switch__state" aria-hidden="true">{{
        checked ? stateLabels.on : stateLabels.off
      }}</span>
    </label>
    <p v-if="description" :id="descriptionId" class="mb-switch__description">
      {{ description }}
    </p>
  </div>
</template>

<style scoped>
.mb-switch__control {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: var(--mb-space-2);
  min-block-size: max(var(--mb-control-sm), 1.5rem);
  cursor: pointer;
  -webkit-user-select: none;
  user-select: none;
  touch-action: manipulation;
}

/* The input lies over the track, so the track is the input's own target (at least 24px). */
.mb-switch__input {
  position: absolute;
  inset-block: 0;
  inset-inline-start: 0;
  inline-size: 2.25rem;
  margin: 0;
  opacity: 0;
  cursor: inherit;
}

.mb-switch__track {
  position: relative;
  flex: none;
  box-sizing: border-box;
  inline-size: 2.25rem;
  block-size: 1.375rem;
  border: 1.5px solid var(--mb-color-text-subtle);
  border-radius: var(--mb-radius-pill);
  background-color: var(--mb-color-sunken);
  transition: background-color var(--mb-duration-fast) var(--mb-ease-standard);
}

.mb-switch__thumb {
  position: absolute;
  inset-block-start: 50%;
  inset-inline-start: 0.1875rem;
  inline-size: 0.875rem;
  block-size: 0.875rem;
  border-radius: 50%;
  background-color: var(--mb-color-text-muted);
  transform: translateY(-50%);
  transition: inset-inline-start var(--mb-duration-fast) var(--mb-ease-standard);
}

.mb-switch__control:has(.mb-switch__input:checked) .mb-switch__track {
  border-color: var(--mb-color-accent);
  background-color: var(--mb-color-accent);
}

.mb-switch__control:has(.mb-switch__input:checked) .mb-switch__thumb {
  inset-inline-start: calc(100% - 0.875rem - 0.1875rem);
  background-color: var(--mb-color-on-accent);
}

.mb-switch__control:has(.mb-switch__input:focus-visible) .mb-switch__track {
  outline: var(--mb-focus-ring-width) solid var(--mb-color-focus);
  outline-offset: var(--mb-focus-ring-offset);
}

.mb-switch__label {
  font-weight: 500;
}

.mb-switch__state {
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.mb-switch__description {
  margin: var(--mb-space-1) 0 0;
  padding-inline-start: calc(2.25rem + var(--mb-space-2));
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.mb-switch--disabled .mb-switch__control {
  cursor: default;
}

.mb-switch--disabled .mb-switch__track,
.mb-switch--disabled .mb-switch__label {
  opacity: 0.55;
}

@media (forced-colors: active) {
  .mb-switch__track {
    border-color: CanvasText;
    background-color: Canvas;
  }

  .mb-switch__thumb {
    background-color: CanvasText;
  }

  .mb-switch__control:has(.mb-switch__input:checked) .mb-switch__track {
    border-color: Highlight;
    background-color: Highlight;
  }

  .mb-switch__control:has(.mb-switch__input:checked) .mb-switch__thumb {
    background-color: HighlightText;
  }

  .mb-switch--disabled .mb-switch__track {
    border-color: GrayText;
  }
}
</style>
