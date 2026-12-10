import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
  // Read workspace source directly: avoid stale pre-bundled CommonJS exports in dev.
  resolve: { alias: { '@my-project/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)) } },
  optimizeDeps: { exclude: ['@my-project/shared'] },
  build: {
    rollupOptions: {
      output: {
        // Cache framework, data and transport code separately from role screens.
        // Keep MapLibre's existing dynamic boundary: public/auth routes do not load it.
        manualChunks(id) {
          const moduleId = id.replace(/\\/g, '/');
          if (moduleId.includes('commonjsHelpers') || /\/node_modules\/(react|react-dom|scheduler|react-router|react-router-dom|@remix-run\/router)\//.test(moduleId)) return 'vendor-framework';
          if (/\/node_modules\/@tanstack\/(react-query|query-core)\//.test(moduleId)) return 'vendor-query';
          if (/\/node_modules\/(axios|socket.io-client|socket.io-parser|engine.io-client|engine.io-parser|@socket.io\/component-emitter)\//.test(moduleId)) return 'vendor-network';
        },
      },
    },
  },
});
