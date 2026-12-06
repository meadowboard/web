<script setup lang="ts">
import { announce, MbButton, toast } from '@meadowboard/ui';
import { computed, ref, useId } from 'vue';
import { submitMutation } from '../connection/mutation.ts';
import { useI18n } from '../i18n/index.ts';
import { NAME_MAX_LENGTH, normalizeName } from '../views/general-settings.ts';
import { setWorkspaceName } from '../workspace-name.ts';

/**
 * Asks an owner or admin of an unnamed workspace for its name, on the first run. Once saved, the
 * sidebar and the browser tab show it, and the form goes away.
 */
const { t } = useI18n();
const id = useId();
const name = ref('');
const saving = ref(false);
const empty = computed(() => normalizeName(name.value) === null);

async function save() {
  const next = normalizeName(name.value);
  if (!next || saving.value) return;
  saving.value = true;
  const answer = await submitMutation('updateWorkspaceSettings', { fields: { name: next } });
  saving.value = false;
  if (answer.kind === 'applied') {
    setWorkspaceName(next);
    announce(t('firstRun.name.saved', { name: next }));
    return;
  }
  if (answer.kind === 'proposed') return;
  toast((answer.kind === 'rejected' && answer.title) || t('general.saveFailed'), {
    kind: 'error',
  });
}
</script>

<template>
  <form class="name-workspace" data-name-workspace @submit.prevent="save">
    <label :for="`${id}-name`" class="label">{{ t('firstRun.name.label') }}</label>
    <p :id="`${id}-hint`" class="hint">{{ t('firstRun.name.hint') }}</p>
    <div class="row">
      <input
        :id="`${id}-name`"
        v-model="name"
        type="text"
        :maxlength="NAME_MAX_LENGTH"
        :aria-describedby="`${id}-hint`"
        autocomplete="organization"
        translate="no"
      />
      <MbButton type="submit" variant="secondary" :busy="saving" :unavailable="empty">{{
        t('firstRun.name.save')
      }}</MbButton>
    </div>
  </form>
</template>

<style scoped>
.name-workspace {
  margin-block: 0 var(--mb-space-6);
  padding: var(--mb-space-4);
  border: 1px solid var(--mb-color-border);
  border-radius: var(--mb-radius-md);
}

.label {
  display: block;
  font-weight: 600;
}

.hint {
  margin-block: var(--mb-space-1) var(--mb-space-3);
  color: var(--mb-color-text-muted);
  font-size: var(--mb-font-size-sm);
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mb-space-2) var(--mb-space-3);
}

input {
  flex: 1 1 14rem;
  min-inline-size: 0;
}
</style>
