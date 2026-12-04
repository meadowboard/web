<script setup lang="ts">
import MbButton from '../Button/Button.vue';
import type { IconName } from '../Icon/index.ts';

/**
 * A button that shows only an icon, drawn as a circle. `label` is its accessible name and is
 * required, because the icon is always decorative.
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
  }>(),
  {
    variant: 'quiet',
    size: 'md',
    type: 'button',
    disabled: false,
    unavailable: false,
    pressed: undefined,
  },
);

const emit = defineEmits<{
  click: [event: MouseEvent];
  'update:pressed': [pressed: boolean];
}>();
</script>

<template>
  <MbButton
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
</template>
