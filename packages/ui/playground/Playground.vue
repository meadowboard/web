<script setup lang="ts">
import { ref } from 'vue';
import { MbButton } from '../src/index.ts';

const clicks = ref(0);
const bold = ref(false);
</script>

<template>
  <main class="playground">
    <h1>Components</h1>

    <section aria-labelledby="button-heading">
      <h2 id="button-heading">Button</h2>
      <div class="row">
        <MbButton @click="clicks++">Save</MbButton>
        <MbButton variant="secondary" @click="clicks++">Cancel</MbButton>
        <MbButton disabled @click="clicks++">Archive</MbButton>
        <MbButton v-model:pressed="bold" variant="secondary">Bold</MbButton>
        <MbButton v-model:pressed="bold">Bold (primary)</MbButton>
      </div>
      <p>Clicks: <output data-testid="clicks">{{ clicks }}</output></p>
    </section>
  </main>
</template>

<style scoped>
.playground {
  padding: var(--mb-space-4);
}

.row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-3);
}
</style>
