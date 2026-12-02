import { defineConfig } from 'vite-plus';

export default defineConfig({
  fmt: {
    singleQuote: true,
    ignorePatterns: ['pnpm-lock.yaml', 'AGENTS.md', '.claude/**'],
  },
  lint: {
    plugins: ['typescript', 'vue', 'import'],
    jsPlugins: [{ name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' }],
    rules: {
      'vite-plus/prefer-vite-plus-imports': 'error',
    },
    // Type errors are reported by `vp run typecheck` (vue-tsc understands single-file components).
    options: { typeAware: true, typeCheck: false },
  },
  run: {
    cache: true,
  },
});
