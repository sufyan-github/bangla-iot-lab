import { defineConfig } from '@playwright/test';
import base from './playwright.config';
import { panelsKeptOpen } from './e2e/panels';

/**
 * The browser tests for the build of the lab with no server (`VITE_LAB_ONLY=1`),
 * for a free static host. It is built into its own folder and served alone:
 * no API and no compile worker are started.
 */
const PORT = 4176;
const origin = `http://localhost:${PORT}`;

export default defineConfig({
  ...base,
  testMatch: 'lab-only.spec.ts',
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
      `VITE_LAB_ONLY=1 vite build --outDir dist-lab-only && ` +
      `vite preview --outDir dist-lab-only --port ${PORT} --strictPort`,
    url: origin,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
