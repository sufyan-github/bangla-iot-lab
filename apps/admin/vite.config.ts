import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * The lab office (D-175): an app of its own, served by a Worker of its own
 * (apps/edge-api/src/office.ts) at an address of its own, behind Cloudflare
 * Access. Nothing of it is in the lab's files.
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    emptyOutDir: true,
  },
  server: {
    port: 5174,
    strictPort: true,
    // In development the server runs with `pnpm --filter @banglalab/edge-api office:dev`.
    proxy: {
      '/v1': { target: 'http://localhost:4190', headers: { origin: 'http://localhost:4190' } },
    },
  },
});
