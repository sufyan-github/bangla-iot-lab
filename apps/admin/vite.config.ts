import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

/**
 * The lab office (D-146): a separate app at /admin, built into the lab's own
 * output (apps/web/dist/admin) so that one Worker serves the lab, the office
 * and the server from one address, and the owner's sign-in is the lab's.
 * Build it after the lab, whose build empties that folder.
 */
export default defineConfig({
  base: '/admin/',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: fileURLToPath(new URL('../web/dist/admin', import.meta.url)),
    emptyOutDir: true,
  },
  server: {
    port: 5174,
    strictPort: true,
    // In development the server runs with `pnpm --filter @banglalab/edge-api dev`.
    proxy: { '/v1': 'http://localhost:4001' },
  },
});
