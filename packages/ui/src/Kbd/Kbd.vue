<script setup lang="ts">
/**
 * A keyboard shortcut hint. `keys` is a list of steps; each step is a chord of keys pressed
 * together, already written the way this platform and locale show them (⌘ on Apple, a
 * translated "Ctrl" elsewhere). Steps are joined by `then` ("G then I"). The hint is decorative:
 * the control it sits on exposes the shortcut with `aria-keyshortcuts`.
 */
defineProps<{
  keys: readonly (readonly string[])[];
  /** The translated word between steps of a sequence. */
  then?: string;
}>();
</script>

<template>
  <span class="mb-kbd" aria-hidden="true">
    <template v-for="(chord, step) in keys" :key="step">
      <span v-if="step > 0" class="mb-kbd__then">{{ then }}</span>
      <span class="mb-kbd__chord">
        <kbd v-for="key in chord" :key="key" :translate="key.length === 1 ? 'no' : undefined">{{
          key
        }}</kbd>
      </span>
    </template>
  </span>
</template>

<style>
.mb-kbd {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 0.25rem;
  color: var(--mb-color-text-subtle);
  font-size: var(--mb-font-size-2xs);
  font-weight: 500;
  white-space: nowrap;
}

.mb-kbd__chord {
  display: inline-flex;
  gap: 0.125rem;
}

.mb-kbd kbd {
  display: inline-grid;
  place-items: center;
  box-sizing: border-box;
  min-inline-size: 1.125rem;
  block-size: 1.125rem;
  padding-inline: 0.25rem;
  border: 1px solid var(--mb-color-hairline);
  border-radius: var(--mb-radius-xs);
  background-color: var(--mb-color-raised);
  font-family: var(--mb-font-mono);
  font-size: inherit;
  line-height: 1;
}

/* Hints are for keyboards; a touch screen without one doesn't need them. */
@media (pointer: coarse) and (not (any-pointer: fine)) {
  .mb-kbd {
    display: none;
  }
}

@media (forced-colors: active) {
  .mb-kbd kbd {
    border-color: CanvasText;
  }
}
</style>
