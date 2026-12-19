<script setup lang="ts">
import { MbIcon, MbTooltip } from '@meadowboard/ui';
import { useI18n } from '../i18n/index.ts';

defineProps<{ id?: string }>();
const { t } = useI18n();
</script>

<template>
  <!-- The text is read with the row; the tooltip only shows it to pointer users. -->
  <MbTooltip :text="t('sync.pendingMark')" mode="label">
    <span :id="id" class="pending-mark">
      <MbIcon name="pending" />
      <span class="mb-visually-hidden">{{ t('sync.pendingMark') }}</span>
    </span>
  </MbTooltip>
</template>

<style scoped>
.pending-mark {
  display: inline-flex;
  flex: none;
  align-items: center;
  margin-inline-start: var(--mb-space-1);
  color: var(--mb-color-text-subtle);
  --mb-icon-size: 0.75rem;
}
</style>
