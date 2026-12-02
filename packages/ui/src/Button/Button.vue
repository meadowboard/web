<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    /** Visual emphasis. Use one primary button per view. */
    variant?: 'primary' | 'secondary';
    /** `button` by default, so a button never submits a form by accident. */
    type?: 'button' | 'submit' | 'reset';
    disabled?: boolean;
    /** Makes this a toggle button (`aria-pressed`). Leave unset for a plain button. */
    pressed?: boolean;
  }>(),
  { variant: 'primary', type: 'button', disabled: false, pressed: undefined },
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
    :class="['mb-button', `mb-button--${variant}`]"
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
  min-block-size: var(--mb-target-size);
  min-inline-size: var(--mb-target-size);
  padding-block: var(--mb-space-2);
  padding-inline: var(--mb-space-4);
  border: 2px solid transparent;
  border-radius: var(--mb-radius-md);
  font: inherit;
  font-weight: 600;
  line-height: 1.25;
  text-align: center;
  cursor: pointer;
  transition:
    background-color var(--mb-duration-fast),
    border-color var(--mb-duration-fast);
}

.mb-button--primary {
  background-color: var(--mb-color-accent);
  color: var(--mb-color-on-accent);
}

.mb-button--primary:hover:not(:disabled) {
  background-color: var(--mb-color-accent-hover);
}

.mb-button--secondary {
  background-color: var(--mb-color-bg);
  border-color: var(--mb-color-border);
  color: var(--mb-color-text);
}

.mb-button--secondary:hover:not(:disabled) {
  border-color: var(--mb-color-text);
}

/* Pressed is shown by shape as well as colour. */
.mb-button[aria-pressed='true'] {
  border-inline-start-width: 0.375rem;
}

.mb-button--primary[aria-pressed='true'] {
  border-color: var(--mb-color-accent-hover);
  border-inline-start-color: var(--mb-color-on-accent);
}

.mb-button--secondary[aria-pressed='true'] {
  background-color: var(--mb-color-surface);
  border-color: var(--mb-color-accent);
}

.mb-button:disabled {
  cursor: not-allowed;
  background-color: var(--mb-color-surface);
  border-color: var(--mb-color-border);
  border-style: dashed;
  color: var(--mb-color-text-muted);
}

@media (forced-colors: active) {
  .mb-button {
    border-color: ButtonText;
    background-color: ButtonFace;
    color: ButtonText;
  }

  .mb-button[aria-pressed='true'] {
    border-color: Highlight;
  }

  .mb-button:disabled {
    border-color: GrayText;
    color: GrayText;
  }
}
</style>
