<script setup lang="ts">
const productName = 'Meadowboard';
</script>

<template>
  <header class="app-header">
    <span class="app-name">{{ productName }}</span>
  </header>
  <main id="main" class="app-main" tabindex="-1"></main>
</template>

<style>
:root {
  color-scheme: light dark;
  font-family: system-ui, sans-serif;
  line-height: 1.5;
}

body {
  margin: 0;
}
</style>

<style scoped>
.app-header {
  display: flex;
  align-items: center;
  padding-block: 0.75rem;
  padding-inline: 1rem;
  border-block-end: 1px solid CanvasText;
}

.app-name {
  font-weight: 600;
}

.app-main {
  padding-block: 1rem;
  padding-inline: 1rem;
}
</style>
