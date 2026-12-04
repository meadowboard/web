<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from '../i18n/index.ts';
import type { Actor } from '../workspace/index.ts';

const props = withDefaults(defineProps<{ actor: Actor; size?: 'sm' | 'md' }>(), { size: 'sm' });
const { locale } = useI18n();

/**
 * Up to two initials from the actor's name, which is user data, not interface text. The shape
 * tells the kind of actor apart (person: circle, agent: rounded square, app: square), so the
 * colour is never the only cue.
 */
const initials = computed(() =>
  props.actor.display_name
    .trim()
    .split(/\s+/u)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? '')
    .join('')
    .toLocaleUpperCase(locale.value),
);
</script>

<template>
  <!-- The initials are drawn from an attribute, so they never join the text of a link or row
       that contains the avatar; callers name the actor in text. -->
  <span
    :class="['avatar', `avatar--${actor.kind}`, `avatar--${size}`]"
    :data-initials="initials"
    :title="actor.display_name"
    aria-hidden="true"
  ></span>
</template>

<style scoped>
.avatar {
  display: inline-grid;
  flex: none;
  place-items: center;
  inline-size: 1.5rem;
  block-size: 1.5rem;
  font-size: 0.625rem;
  font-weight: 650;
  letter-spacing: 0.02em;
  line-height: 1;
}

.avatar::before {
  content: attr(data-initials);
}

.avatar--md {
  inline-size: 2rem;
  block-size: 2rem;
  font-size: 0.75rem;
}

.avatar--human {
  border-radius: 50%;
  background-color: var(--mb-color-person);
  color: var(--mb-color-on-person);
}

.avatar--agent {
  border-radius: 30%;
  background-color: var(--mb-color-agent);
  color: var(--mb-color-on-agent);
}

.avatar--app {
  border-radius: 0.125rem;
  background-color: var(--mb-color-app);
  color: var(--mb-color-on-app);
}

@media (forced-colors: active) {
  .avatar {
    border: 1px solid CanvasText;
  }
}
</style>
