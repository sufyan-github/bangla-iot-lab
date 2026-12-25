import { defineConfig } from '@playwright/test';
import base from './playwright.config';
import { panelsKeptOpen } from './e2e/panels';

/**
 * The browser tests for visitors (D-150): the lab as it is deployed, with
 * accounts asked for, built into its own folder and served alone. With no
 * server to answer, nobody is signed in; a test that needs an answer gives it.
 */
const PORT = 4177;
const origin = `http://localhost:${PORT}`;

export default defineConfig({
  ...base,
  testMatch: 'visitor.spec.ts',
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
      `VITE_API_URL= vite build --outDir dist-visitor && ` +
      `vite preview --outDir dist-visitor --port ${PORT} --strictPort`,
    url: origin,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
