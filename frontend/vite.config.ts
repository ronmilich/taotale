import { fileRoutes } from 'filesystem-routing/vite';
import { defineConfig } from 'vitest/config';
import solid from '@solidjs/vite-plugin';
import { productionCss } from './build/styles.ts';

export default defineConfig(({ command }) => ({
  css: command === 'build' ? productionCss() : undefined,
  // Turnkey client mode: no index.html and no mount file — the plugin generates
  // the entries around src/App.tsx (wrapped in src/Document.tsx) and `vite build`
  // prerenders the shell into a purely static dist/client.
  plugins: [
    // `extensions` makes @solidjs/vite-plugin also compile the `?pick=` route
    // modules the fileRoutes plugin emits (their ids end in a query string).
    solid({ start: true, extensions: ['.jsx', '.tsx'], diagnostics: true }), // add `ssr: true` for streaming SSR
    fileRoutes({ types: true }),
  ],
  server: {
    host: '127.0.0.1',
    port: 3000,
    strictPort: true,
    cors: { origin: ['http://127.0.0.1:3000', 'http://localhost:3000'] },
    proxy: {
      '^/api(?:/|$)': { target: 'http://127.0.0.1:8080', changeOrigin: false },
    },
  },
  test: {
    environment: 'jsdom',
    globals: false,
    include: ['src/**/*.test.{ts,tsx}', 'build/*.test.ts'],
    setupFiles: ['./vitest-setup.ts'],
    // if you have few tests, try commenting this
    // out to improve performance:
    isolate: false,
  },
  build: {
    target: 'esnext',
    assetsInlineLimit: 0,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // Let Vite attach the combined stylesheet to the prerendered shell.
            { name: 'styles', test: /\.css$/ },
            { name: 'runtime', test: /node_modules/ },
            // Coalesce small helpers without pulling the Editor into every route.
            { name: 'shared', minShareCount: 2, maxModuleSize: 12_000 },
            // Both lazy editor routes load DraftEditor. Compress their common UI together.
            { name: 'editor', test: /src\/(features\/editor\/|routes\/(create|items\/.*\/edit)).*\.tsx/ },
            // Keep the two practice screens in a single lazy chunk.
            { name: 'practice', test: /src\/(features|routes)\/practice\/.*\.tsx/ },
          ],
        },
      },
    },
  },
}));
