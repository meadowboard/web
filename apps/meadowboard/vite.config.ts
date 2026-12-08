import vue from '@vitejs/plugin-vue';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  plugins: [
    vue(),
    VitePWA({
      // A new version waits until the app asks for it, so nobody loses work to a sudden reload.
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        id: '/',
        name: 'Meadowboard',
        short_name: 'Meadowboard',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        // The light theme's background, so the splash screen and the title bar match the app.
        background_color: '#fbfbf7',
        theme_color: '#fbfbf7',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'icons/maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Precache the whole app shell, including every message catalogue, so it starts offline.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest}'],
        navigateFallback: 'index.html',
        // Server routes, such as the OIDC callback, must reach the server, not the app shell.
        navigateFallbackDenylist: [/^\/v1\//, /^\/oauth\//, /^\/mcp(\/|$)/, /^\/\.well-known\//],
        cleanupOutdatedCaches: true,
        // Shows Web Push notifications and opens their item when one is clicked.
        importScripts: ['push-sw.js'],
      },
    }),
  ],
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts'],
  },
});
