<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    /**
     * Visual emphasis. `highlight` is the one main action of a screen (such as New item),
     * `primary` confirms a form or dialog, `secondary` is everything else, and `quiet` sits in
     * dense rows where a full button would be too heavy.
     */
    variant?: 'highlight' | 'primary' | 'secondary' | 'quiet';
    /** A smaller button for toolbars and filter rows; still at least 36px tall. */
    compact?: boolean;
    /** `button` by default, so a button never submits a form by accident. */
    type?: 'button' | 'submit' | 'reset';
    disabled?: boolean;
    /** Makes this a toggle button (`aria-pressed`). Leave unset for a plain button. */
    pressed?: boolean;
  }>(),
  { variant: 'primary', type: 'button', disabled: false, pressed: undefined, compact: false },
);

const emit = defineEmits<{
  click: [event: MouseEvent];
  'update:pressed': [pressed: boolean];
}>();

function onClick(event: MouseEvent) {
  emit('click', event);
  if (props.pressed !== undefined) emit('update:pressed', !props.pressed);
}
</script>

<template>
  <button
    :type="type"
    :disabled="disabled"
    :aria-pressed="pressed"
    :class="['mb-button', `mb-button--${variant}`, { 'mb-button--compact': compact }]"
    @click="onClick"
  >
    <slot />
  </button>
</template>

<style scoped>
.mb-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--mb-space-2);
  box-sizing: border-box;
  min-block-size: var(--mb-target-size);
  min-inline-size: var(--mb-target-size);
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-5);
  border: 1px solid transparent;
  border-radius: var(--mb-radius-pill);
  font: inherit;
  font-size: var(--mb-font-size-sm);
  font-weight: 600;
  line-height: 1.25;
  text-align: center;
  cursor: pointer;
  transition:
    background-color var(--mb-duration-fast),
    border-color var(--mb-duration-fast),
    box-shadow var(--mb-duration-fast);
}

.mb-button--compact {
  min-block-size: var(--mb-target-size-compact);
  min-inline-size: var(--mb-target-size-compact);
  padding-block: var(--mb-space-1);
  padding-inline: var(--mb-space-4);
}

.mb-button--highlight {
  background-color: var(--mb-color-highlight);
  color: var(--mb-color-on-highlight);
}

@media (hover: hover) {
  .mb-button--highlight:hover:not(:disabled) {
    box-shadow: inset 0 0 0 2px var(--mb-color-on-highlight);
  }
}

.mb-button--primary {
  background-color: var(--mb-color-accent);
  color: var(--mb-color-on-accent);
}

@media (hover: hover) {
  .mb-button--primary:hover:not(:disabled) {
    background-color: var(--mb-color-accent-hover);
  }
}

.mb-button--secondary {
  background-color: var(--mb-color-raised);
  border-color: var(--mb-color-hairline);
  box-shadow: var(--mb-shadow-raised);
  color: var(--mb-color-text);
}

@media (hover: hover) {
  .mb-button--secondary:hover:not(:disabled) {
    border-color: var(--mb-color-border);
  }
}

.mb-button--quiet {
  background-color: transparent;
  color: var(--mb-color-text);
}

@media (hover: hover) {
  .mb-button--quiet:hover:not(:disabled) {
    background-color: var(--mb-color-surface);
  }
}

/* Touch and click feedback that doesn't rely on hover. */
.mb-button:active:not(:disabled) {
  transform: scale(0.97);
}

/* Pressed is shown by shape as well as colour: a ring and a check-like inset. */
.mb-button[aria-pressed='true'] {
  box-shadow: inset 0 0 0 2px currentcolor;
}

.mb-button--secondary[aria-pressed='true'],
.mb-button--quiet[aria-pressed='true'] {
  background-color: var(--mb-color-accent);
  border-color: var(--mb-color-accent);
  color: var(--mb-color-on-accent);
  box-shadow: inset 0 0 0 2px var(--mb-color-on-accent);
}

.mb-button:disabled {
  cursor: not-allowed;
  background-color: var(--mb-color-surface);
  border-color: var(--mb-color-border);
  border-style: dashed;
  box-shadow: none;
  color: var(--mb-color-text-muted);
}

@media (forced-colors: active) {
  .mb-button {
    border-color: ButtonText;
    background-color: ButtonFace;
    color: ButtonText;
  }

  .mb-button[aria-pressed='true'],
  .mb-button--secondary[aria-pressed='true'],
  .mb-button--quiet[aria-pressed='true'] {
    border-color: Highlight;
    border-width: 3px;
    background-color: ButtonFace;
    color: ButtonText;
  }

  .mb-button:disabled {
    border-color: GrayText;
    color: GrayText;
  }
}
</style>
