import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  plugins: [vue()],
  test: {
    environment: 'happy-dom',
    // Process CSS so tests can read the token files.
    css: true,
    include: ['src/**/*.test.ts'],
  },
});
