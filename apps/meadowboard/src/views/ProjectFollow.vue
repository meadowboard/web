<script setup lang="ts">
import { announce, MbButton } from '@meadowboard/ui';
import { ref, useId, watch } from 'vue';
import { readFollowing, submitFollow } from '../connection/follow.ts';
import { useI18n } from '../i18n/index.ts';

/**
 * Follow a project, or stop following it, to be notified when someone posts an update on it.
 * Shown once the server has said whether the person follows it.
 */
const props = defineProps<{ projectId: string }>();
const { t } = useI18n();
const id = useId();

const following = ref<boolean>();
const busy = ref(false);
const problem = ref<string>();

watch(
  () => props.projectId,
  async (projectId) => {
    following.value = undefined;
    problem.value = undefined;
    const answer = await readFollowing(projectId);
    // The page may have moved on to another project meanwhile.
    if (projectId === props.projectId) following.value = answer;
  },
  { immediate: true },
);

async function toggle(next: boolean) {
  if (busy.value) return;
  busy.value = true;
  problem.value = undefined;
  const result = await submitFollow(props.projectId, next);
  busy.value = false;
  if (result.kind === 'rejected') {
    problem.value = t(
      result.reasonKey === 'problem.unreachable'
        ? 'project.follow.unreachable'
        : 'project.follow.failed',
    );
    return;
  }
  following.value = next;
  announce(t(next ? 'project.follow.on' : 'project.follow.off'));
}
</script>

<template>
  <div v-if="following !== undefined" class="follow">
    <MbButton
      variant="secondary"
      size="sm"
      :pressed="following"
      :aria-describedby="`${id}-help`"
      @update:pressed="toggle"
    >
      {{ t('project.follow.button') }}
    </MbButton>
    <span :id="`${id}-help`" class="mb-visually-hidden">
      {{ t(following ? 'project.follow.helpOn' : 'project.follow.helpOff') }}
    </span>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
  </div>
</template>

<style scoped>
.follow {
  display: flex;
  align-items: center;
  gap: var(--mb-space-2);
}

.problem {
  margin: 0;
  padding-inline-start: var(--mb-space-2);
  border-inline-start: 3px solid var(--mb-color-danger);
  font-size: var(--mb-font-size-sm);
}
</style>
