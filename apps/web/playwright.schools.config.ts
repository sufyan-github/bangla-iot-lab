import { defineConfig } from '@playwright/test';
import base from './playwright.config';
import { panelsKeptOpen } from './e2e/panels';

/**
 * The browser tests for classes (D-172): the lab with schools open, and the
 * live server itself (apps/edge-api) in Cloudflare's local runtime, with an
 * empty database made for the run. Schools work at once here; that the owner
 * approves them first is tested with the server.
 */
const PORT = 4178;
const origin = `http://localhost:${PORT}`;
const data = '../web/test-data/schools';
process.env.E2E_API_URL = origin;

export default defineConfig({
  ...base,
  testMatch: 'schools.spec.ts',
  testIgnore: [],
  use: { ...base.use, baseURL: origin },
  projects: base.projects!.map((project) =>
    project.name === 'desktop'
      ? { ...project, use: { ...project.use, storageState: panelsKeptOpen(origin) } }
      : project,
  ),
  webServer: {
    command:
      `node scripts/copy-licences.mjs && node scripts/copy-esp32sim.mjs && ` +
      `VITE_API_URL= VITE_SCHOOLS=1 vite build --outDir dist-schools && ` +
      `rm -rf test-data/schools && cd ../edge-api && ` +
      `pnpm exec wrangler d1 migrations apply DB --local --persist-to ${data} && ` +
      `pnpm exec wrangler dev --port ${PORT} --persist-to ${data} --assets ../web/dist-schools ` +
      `--var WEB_ORIGIN:${origin} --var SCHOOLS:open --var SCHOOL_APPROVAL:automatic ` +
      // One browser test signs up several people: fewer rounds than live, the same road.
      `--var PASSWORD_ROUNDS:10000`,
    env: { CI: '1' },
    url: `${origin}/v1/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
