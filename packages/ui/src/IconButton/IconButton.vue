<script setup lang="ts">
import MbButton from '../Button/Button.vue';
import type { IconName } from '../Icon/index.ts';
import { MbTooltip } from '../Tooltip/index.ts';

defineOptions({ inheritAttrs: false });

/**
 * A button that shows only an icon, drawn as a circle. `label` is its accessible name and is
 * required, because the icon is always decorative. A tooltip shows the label, and the shortcut
 * when `keys` is given (pass `aria-keyshortcuts` too). Other attributes go to the button.
 */
withDefaults(
  defineProps<{
    icon: IconName;
    label: string;
    variant?: 'quiet' | 'secondary';
    size?: 'sm' | 'md';
    type?: 'button' | 'submit' | 'reset';
    disabled?: boolean;
    unavailable?: boolean;
    pressed?: boolean;
    /** Shortcut hint for the tooltip; see MbKbd. */
    keys?: readonly (readonly string[])[];
    then?: string;
  }>(),
  {
    variant: 'quiet',
    size: 'md',
    type: 'button',
    disabled: false,
    unavailable: false,
    pressed: undefined,
    keys: undefined,
    then: undefined,
  },
);

const emit = defineEmits<{
  click: [event: MouseEvent];
  'update:pressed': [pressed: boolean];
}>();
</script>

<template>
  <MbTooltip :text="label" mode="label" :keys="keys" :then="then">
    <MbButton
      v-bind="$attrs"
      class="mb-button--icon"
      :icon="icon"
      :aria-label="label"
      :variant="variant"
      :size="size"
      :type="type"
      :disabled="disabled"
      :unavailable="unavailable"
      :pressed="pressed"
      @click="emit('click', $event)"
      @update:pressed="emit('update:pressed', $event)"
    />
  </MbTooltip>
</template>
