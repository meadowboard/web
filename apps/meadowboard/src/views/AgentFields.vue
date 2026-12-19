<script setup lang="ts">
import { MbTextField } from '@meadowboard/ui';
import { computed, useId } from 'vue';
import { AUTONOMY, SCOPES, type Autonomy, type Scope } from '../connection/agents.ts';
import { useI18n } from '../i18n/index.ts';

/** The editable parts of an agent, shared by registering and editing. */
export interface AgentDraft {
  name: string;
  description: string;
  autonomy: Autonomy;
  scopes: Scope[];
}

const props = defineProps<{
  /** Owners and admins may grant `auto` and `confidential:read`. */
  admin: boolean;
  nameError?: string;
  /**
   * What an admin already granted this agent. A member keeps those choices visible and may
   * remove them, but may add no scope while the agent has `auto` or `confidential:read`.
   */
  granted?: { autonomy: Autonomy; scopes: readonly Scope[] };
}>();
const draft = defineModel<AgentDraft>({ required: true });

const { t } = useI18n();
const id = useId();

const elevated = computed(
  () =>
    !props.admin &&
    props.granted !== undefined &&
    (props.granted.autonomy === 'auto' || props.granted.scopes.includes('confidential:read')),
);
const autonomyChoices = computed(() =>
  AUTONOMY.filter((a) => a !== 'auto' || props.admin || props.granted?.autonomy === 'auto'),
);
const scopeChoices = computed(() =>
  SCOPES.filter(
    (s) =>
      s !== 'confidential:read' ||
      props.admin ||
      props.granted?.scopes.includes('confidential:read'),
  ),
);
/** A scope a member may not add right now. */
const locked = (scope: Scope) => elevated.value && !props.granted!.scopes.includes(scope);

const scopeLabel = (scope: string) => t(`authorize.scope.${scope.replace(':', '.')}`);

function setScope(scope: Scope, on: boolean) {
  const next = new Set(draft.value.scopes);
  if (on) next.add(scope);
  else next.delete(scope);
  draft.value = { ...draft.value, scopes: SCOPES.filter((s) => next.has(s)) };
}
</script>

<template>
  <div class="agent-fields">
    <MbTextField
      :model-value="draft.name"
      :label="t('agents.register.name')"
      :error="nameError"
      autocomplete="off"
      required
      @update:model-value="draft = { ...draft, name: $event }"
      autocapitalize="sentences"
      enterkeyhint="done"
    />
    <MbTextField
      :model-value="draft.description"
      :label="t('agents.register.description')"
      :description="t('agents.register.descriptionHint')"
      autocomplete="off"
      @update:model-value="draft = { ...draft, description: $event }"
      autocapitalize="sentences"
      enterkeyhint="done"
    />
    <fieldset>
      <legend>{{ t('agents.autonomy') }}</legend>
      <label v-for="choice in autonomyChoices" :key="choice" class="choice">
        <input
          type="radio"
          :name="`${id}-autonomy`"
          :value="choice"
          :checked="draft.autonomy === choice"
          :aria-describedby="`${id}-autonomy-${choice}`"
          @change="draft = { ...draft, autonomy: choice }"
        />
        <span>
          <span class="choice-name">{{ t(`agents.autonomy.${choice}`) }}</span>
          <span :id="`${id}-autonomy-${choice}`" class="hint">{{
            t(`agents.autonomy.${choice}.hint`)
          }}</span>
        </span>
      </label>
    </fieldset>
    <fieldset>
      <legend>{{ t('agents.scopes') }}</legend>
      <p :id="`${id}-scopes-hint`" class="hint">
        {{ t(elevated ? 'agents.scopes.lockedHint' : 'agents.scopes.hint') }}
      </p>
      <label v-for="scope in scopeChoices" :key="scope" class="choice">
        <input
          type="checkbox"
          :value="scope"
          :checked="draft.scopes.includes(scope)"
          :disabled="locked(scope)"
          :aria-describedby="`${id}-scopes-hint`"
          @change="setScope(scope, ($event.target as HTMLInputElement).checked)"
        />
        <span class="choice-name">{{ scopeLabel(scope) }}</span>
      </label>
    </fieldset>
  </div>
</template>

<style scoped>
.agent-fields {
  display: grid;
  gap: var(--mb-space-4);
}

fieldset {
  margin: 0;
  padding: 0;
  border: 0;
}

legend {
  padding: 0;
  font-weight: 600;
}

.hint {
  display: block;
  margin-block: var(--mb-space-1) 0;
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.choice {
  display: flex;
  align-items: flex-start;
  gap: var(--mb-space-2);
  min-block-size: 1.5rem;
  margin-block-start: var(--mb-space-2);
}

.choice input {
  flex: none;
  inline-size: 1.125rem;
  block-size: 1.125rem;
  margin: 0.15rem 0 0;
  accent-color: var(--mb-color-accent);
}

.choice:has(input:disabled) {
  color: var(--mb-color-text-disabled);
}

.choice-name {
  font-weight: 500;
}
</style>
