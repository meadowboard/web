<script setup lang="ts">
import { MbIcon, type IconName } from '../Icon/index.ts';

const props = withDefaults(
  defineProps<{
    /**
     * Visual emphasis. `highlight` is the one main action of a screen (such as New item),
     * `primary` confirms a form or dialog, `secondary` is everything else that must look like a
     * button, `quiet` sits in toolbars and rows, and `danger` is only the final step of a
     * destructive confirmation.
     */
    variant?: 'highlight' | 'primary' | 'secondary' | 'quiet' | 'danger';
    /** `sm` for rows and toolbars, `md` by default, `lg` for one main action per page or dialog. */
    size?: 'sm' | 'md' | 'lg';
    /** An icon before the label. */
    icon?: IconName;
    /** `button` by default, so a button never submits a form by accident. */
    type?: 'button' | 'submit' | 'reset';
    /** Natively disabled: skipped by Tab. Prefer `unavailable` when you can say why. */
    disabled?: boolean;
    /**
     * Can't be used right now, but stays focusable so the reason next to it (or in its
     * description) can be found. Sets `aria-disabled` and ignores activation.
     */
    unavailable?: boolean;
    /**
     * Waiting for the server (sign-in, invitations, exports). A spinner replaces the icon, the
     * label stays, and activation is ignored. Local changes never show this.
     */
    busy?: boolean;
    /** Makes this a toggle button (`aria-pressed`). Leave unset for a plain button. */
    pressed?: boolean;
  }>(),
  {
    variant: 'primary',
    size: 'md',
    icon: undefined,
    type: 'button',
    disabled: false,
    unavailable: false,
    busy: false,
    pressed: undefined,
  },
);

const emit = defineEmits<{
  click: [event: MouseEvent];
  'update:pressed': [pressed: boolean];
}>();

function onClick(event: MouseEvent) {
  if (props.unavailable || props.busy) {
    // A submit button that can't be used must not submit its form either.
    event.preventDefault();
    return;
  }
  emit('click', event);
  if (props.pressed !== undefined) emit('update:pressed', !props.pressed);
}
</script>

<template>
  <button
    :type="type"
    :disabled="disabled"
    :aria-disabled="unavailable || undefined"
    :aria-busy="busy || undefined"
    :aria-pressed="pressed"
    :class="['mb-button', `mb-button--${variant}`, `mb-button--${size}`]"
    @click="onClick"
  >
    <span v-if="busy" class="mb-button__spinner" aria-hidden="true" />
    <MbIcon v-else-if="icon" :name="icon" />
    <slot />
  </button>
</template>

<style scoped>
.mb-button {
  --mb-icon-size: 1rem;

  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  box-sizing: border-box;
  min-block-size: var(--mb-control-md);
  min-inline-size: var(--mb-control-md);
  padding-block: 0;
  padding-inline: 0.75rem;
  border: 1px solid transparent;
  border-radius: var(--mb-radius-pill);
  font: inherit;
  font-size: var(--mb-font-size-sm);
  font-weight: 550;
  line-height: var(--mb-line-height-sm);
  text-align: center;
  cursor: pointer;
  touch-action: manipulation;
  transition:
    background-color var(--mb-duration-fast),
    border-color var(--mb-duration-fast),
    color var(--mb-duration-fast),
    transform var(--mb-duration-fast);
}

.mb-button--sm {
  min-block-size: var(--mb-control-sm);
  min-inline-size: var(--mb-control-sm);
  padding-inline: 0.625rem;
}

.mb-button--lg {
  min-block-size: var(--mb-control-lg);
  min-inline-size: var(--mb-control-lg);
  padding-inline: 1rem;
}

/* Icon-only buttons (MbIconButton) are circles. */
.mb-button--icon {
  inline-size: var(--mb-control-md);
  block-size: var(--mb-control-md);
  padding: 0;
}

.mb-button--icon.mb-button--sm {
  inline-size: var(--mb-control-sm);
  block-size: var(--mb-control-sm);
}

.mb-button--highlight {
  background-color: var(--mb-color-highlight);
  box-shadow: inset 0 0 0 1px var(--mb-color-highlight-edge);
  color: var(--mb-color-on-highlight);
}

.mb-button--primary {
  background-color: var(--mb-color-accent);
  color: var(--mb-color-on-accent);
}

.mb-button--secondary {
  background-color: var(--mb-color-raised);
  border-color: var(--mb-color-border);
  color: var(--mb-color-text);
}

.mb-button--quiet {
  background-color: transparent;
  color: var(--mb-color-text-muted);
}

.mb-button--danger {
  background-color: var(--mb-color-danger-solid);
  color: var(--mb-color-on-danger-solid);
}

@media (hover: hover) {
  .mb-button--highlight:hover:enabled:not([aria-disabled='true'], [aria-busy='true']) {
    background-color: var(--mb-color-highlight-hover);
  }

  .mb-button--primary:hover:enabled:not([aria-disabled='true'], [aria-busy='true']) {
    background-color: var(--mb-color-accent-hover);
  }

  .mb-button--danger:hover:enabled:not([aria-disabled='true'], [aria-busy='true']) {
    box-shadow: inset 0 0 0 1.5px var(--mb-color-on-danger-solid);
  }

  .mb-button--secondary:hover:enabled:not([aria-disabled='true'], [aria-busy='true']),
  .mb-button--quiet:hover:enabled:not([aria-disabled='true'], [aria-busy='true']) {
    background-color: var(--mb-color-hover);
    color: var(--mb-color-text);
  }
}

/* The only feedback on touch, so it is immediate. */
.mb-button:active:enabled:not([aria-disabled='true'], [aria-busy='true']) {
  transform: scale(0.98);
}

.mb-button--secondary:active:enabled:not([aria-disabled='true'], [aria-busy='true']),
.mb-button--quiet:active:enabled:not([aria-disabled='true'], [aria-busy='true']) {
  background-color: var(--mb-color-pressed);
  color: var(--mb-color-text);
}

/*
 * Pressed toggles are filled and bold, and carry an inset ring in the text colour, so the
 * state never depends on colour alone.
 */
.mb-button[aria-pressed='true'] {
  font-weight: 600;
  box-shadow: inset 0 0 0 1.5px currentcolor;
}

.mb-button--secondary[aria-pressed='true'],
.mb-button--quiet[aria-pressed='true'] {
  background-color: var(--mb-color-selected);
  color: var(--mb-color-text);
}

.mb-button:disabled,
.mb-button[aria-disabled='true'] {
  cursor: default;
  background-color: transparent;
  border-color: var(--mb-color-hairline);
  box-shadow: none;
  color: var(--mb-color-text-disabled);
}

.mb-button[aria-busy='true'] {
  cursor: progress;
}

/* Takes the icon's slot so the button keeps its width; the ring inside is 0.875rem. */
.mb-button__spinner {
  display: grid;
  flex: none;
  place-items: center;
  inline-size: var(--mb-icon-size);
  block-size: var(--mb-icon-size);
}

.mb-button__spinner::before {
  content: '';
  box-sizing: border-box;
  inline-size: 0.875rem;
  block-size: 0.875rem;
  border: 1.5px solid currentcolor;
  border-block-start-color: transparent;
  border-radius: 50%;
  animation: mb-button-spin 0.8s linear infinite;
}

@keyframes mb-button-spin {
  to {
    transform: rotate(1turn);
  }
}

@media (prefers-reduced-motion: reduce) {
  .mb-button__spinner::before {
    animation: none;
    border-style: dotted;
  }
}

:root[data-motion] .mb-button__spinner::before {
  animation: none;
  border-style: dotted;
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

  .mb-button:disabled,
  .mb-button[aria-disabled='true'] {
    border-color: GrayText;
    color: GrayText;
  }
}
</style>
