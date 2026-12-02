<script setup lang="ts">
import { liveMessages } from './announcer.ts';
</script>

<template>
  <div class="mb-visually-hidden">
    <div role="status" aria-live="polite" aria-atomic="true" data-mb-live="polite">
      {{ liveMessages.polite.value }}
    </div>
    <div role="alert" aria-live="assertive" aria-atomic="true" data-mb-live="assertive">
      {{ liveMessages.assertive.value }}
    </div>
  </div>
</template>
