<script setup lang="ts">
import { computed, ref } from 'vue';
import { MbButton, MbTextField } from '../src/index.ts';

const clicks = ref(0);
const bold = ref(false);
const title = ref('');
const email = ref('');
const emailError = computed(() =>
  email.value.includes('@') ? undefined : 'Enter an email address.',
);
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

    <section id="text-field" aria-labelledby="text-field-heading">
      <h2 id="text-field-heading">Text field</h2>
      <div class="stack">
        <MbTextField v-model="title" label="Title" autocomplete="off" />
        <p>Value: <output data-testid="title-value">{{ title }}</output></p>
        <MbTextField
          v-model="email"
          type="email"
          label="Email"
          autocomplete="email"
          required
          description="We only use it to sign you in."
          :error="emailError"
        />
        <MbTextField label="Project key" model-value="MDW" disabled />
      </div>
    </section>
  </main>
</template>

<style scoped>
.playground {
  padding: var(--mb-space-4);
}

.stack {
  display: flex;
  flex-direction: column;
  gap: var(--mb-space-4);
  max-inline-size: 30rem;
}

.row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mb-space-3);
}
</style>
