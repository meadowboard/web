<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from '../i18n/index.ts';
import type { Actor } from '../workspace/index.ts';
import { isKnownKind } from './actors.ts';

const props = withDefaults(
  defineProps<{
    actor: Pick<Actor, 'kind' | 'display_name'>;
    size?: 'xs' | 'sm' | 'md' | 'lg';
    /** The person an agent or app acted for, shown as a small circle on its corner. */
    principal?: Pick<Actor, 'kind' | 'display_name'>;
  }>(),
  { size: 'sm', principal: undefined },
);
const { locale } = useI18n();

/**
 * Up to two initials from a name, which is user data, not interface text. The shape tells the
 * kind of actor apart (person: circle, agent: rounded square, app: hexagon, a kind this client
 * doesn't know: an outlined circle), so colour is never
 * the only cue, and it survives forced colours as an outline. The initials are drawn from an
 * attribute, so they never join the text of a link or row that contains the avatar; callers
 * name the actor (and any principal) in text.
 */
function initialsOf(name: string): string {
  return name
    .trim()
    .split(/\s+/u)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? '')
    .join('')
    .toLocaleUpperCase(locale.value);
}

const initials = computed(() => (props.size === 'xs' ? '' : initialsOf(props.actor.display_name)));
const kind = computed(() => (isKnownKind(props.actor.kind) ? props.actor.kind : 'unknown'));
const title = computed(() => props.actor.display_name);
</script>

<template>
  <span
    :class="['avatar', `avatar--${kind}`, `avatar--${size}`]"
    :data-initials="initials"
    :title="title"
    aria-hidden="true"
  >
    <svg class="shape" viewBox="0 0 16 16" focusable="false">
      <rect v-if="kind === 'agent'" x="0.5" y="0.5" width="15" height="15" rx="4.5" />
      <path v-else-if="kind === 'app'" d="M8 0.6 14.6 4.3V11.7L8 15.4 1.4 11.7V4.3Z" />
      <circle v-else cx="8" cy="8" r="7.5" />
    </svg>
    <span v-if="principal" class="principal" :data-initials="initialsOf(principal.display_name)" />
  </span>
</template>

<style scoped>
.avatar {
  position: relative;
  /* Keeps the initials' z-index inside the avatar. */
  isolation: isolate;
  display: inline-grid;
  flex: none;
  place-items: center;
  inline-size: var(--mb-avatar-size);
  block-size: var(--mb-avatar-size);
  font-size: calc(var(--mb-avatar-size) * 0.42);
  font-weight: 650;
  line-height: 1;
  --mb-avatar-size: var(--mb-avatar-sm);
}

.avatar--xs {
  --mb-avatar-size: var(--mb-avatar-xs);
}

.avatar--md {
  --mb-avatar-size: var(--mb-avatar-md);
}

.avatar--lg {
  --mb-avatar-size: var(--mb-avatar-lg);
}

/* Child of .avatar, so a container's rule for icons (`.slot svg`) doesn't resize it. */
.avatar > .shape {
  position: absolute;
  inset: 0;
  inline-size: 100%;
  block-size: 100%;
  overflow: visible;
}

/* Drawn above the shape, which comes later in the markup. */
.avatar::before {
  position: relative;
  z-index: 1;
  content: attr(data-initials);
}

.avatar--human {
  color: var(--mb-color-on-person);
}

.avatar--human .shape > * {
  fill: var(--mb-color-person);
}

/* The light agent fill is under 3:1 against the page, so it gets an inner line. */
.avatar--agent {
  color: var(--mb-color-on-agent);
}

.avatar--agent .shape > * {
  fill: var(--mb-color-agent);
  stroke: var(--mb-color-agent-line);
  stroke-width: 1;
}

.avatar--app {
  color: var(--mb-color-on-app);
}

.avatar--app .shape > * {
  fill: var(--mb-color-app);
  stroke: var(--mb-color-app);
  stroke-linejoin: round;
}

.avatar--unknown {
  color: var(--mb-color-text-muted);
}

.avatar--unknown .shape > * {
  fill: var(--mb-color-bg);
  stroke: var(--mb-color-text-muted);
  stroke-width: 1;
}

/* The principal: a person's circle at half size on the bottom inline-end corner. */
.principal {
  position: absolute;
  inset-block-end: -0.1875rem;
  inset-inline-end: -0.1875rem;
  display: grid;
  place-items: center;
  inline-size: 55%;
  block-size: 55%;
  border-radius: 50%;
  background-color: var(--mb-color-person);
  box-shadow: 0 0 0 1.5px var(--mb-color-bg);
  color: var(--mb-color-on-person);
  font-size: 0;
}

@media (forced-colors: active) {
  .avatar {
    color: CanvasText;
  }

  .avatar .shape > * {
    fill: Canvas;
    stroke: CanvasText;
    stroke-width: 1;
  }

  .principal {
    border: 1px solid CanvasText;
    background-color: Canvas;
  }
}
</style>
