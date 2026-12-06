import { expect, test } from '@playwright/test';
import { writeProgram } from './editor';

/**
 * The build of the lab with no server (`VITE_LAB_ONLY=1`), as on a free static
 * host. Run with `playwright.lab-only.config.ts`, which serves that build and
 * starts no API.
 */

/** Requests this page made to anywhere but the lab's own site. */
let elsewhere: string[] = [];

test.beforeEach(async ({ page }, testInfo) => {
  // Nothing in this build may ask a server for anything.
  const site = new URL(testInfo.project.use.baseURL!).host;
  elsewhere = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (/^https?:$/.test(url.protocol) && url.host !== site) elsewhere.push(request.url());
  });
});

test.afterEach(() => {
  expect(elsewhere).toEqual([]);
});

test('no sign-in: the account pages say what this version has', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('open-example-uno')).toBeVisible();
  await expect(page.getByTestId('nav-account')).toHaveCount(0);
  for (const path of ['/account', '/account/verify', '/owner']) {
    await page.goto(path);
    await expect(page.getByTestId('lab-only-page')).toBeVisible();
  }
  await page.getByTestId('lab-only-page').getByRole('link').click();
  await expect(page.getByTestId('open-example-uno')).toBeVisible();
});

test('ready-made programs run; code of one’s own says it needs the full lab', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('open-example-uno').click();
  await expect(page.locator('[data-part="UNO1"]')).toBeVisible();
  await page.getByTestId('run').click();
  const led = page.locator('[data-part="LED1"]');
  await expect(led).toHaveAttribute('data-led-state', 'on');
  await expect(led).toHaveAttribute('data-led-state', 'off');

  await page.getByTestId('tab-code').click();
  await expect(page.getByTestId('upload-status').locator('[data-uploaded]')).toBeVisible();
  // Putting the program on a real board is not offered: it has not been tried on one yet.
  await expect(page.getByTestId('real-board')).toHaveCount(0);
  await writeProgram(page, 'void setup() {}\nvoid loop() {}\n');
  await expect(page.getByTestId('upload')).toBeDisabled();
  await expect(page.getByTestId('lab-only-code')).toBeVisible();
  await page.getByTestId('starter').selectOption('blink');
  await expect(page.getByTestId('upload-status').locator('[data-uploaded]')).toBeVisible();
});

test('a lesson opens and puts its ready-made program on the board', async ({ page }) => {
  await page.goto('/lessons');
  await page.locator('[data-lesson="esp32-blink"]').getByTestId('lesson-start').click();
  await expect(page.getByTestId('lesson-panel')).toHaveAttribute('data-lesson', 'esp32-blink');
  await page.getByTestId('tab-code').click();
  await expect(page.getByTestId('code-panel')).toHaveAttribute('data-board', 'esp32');
  await expect(page.getByTestId('engine')).toHaveCount(0);
});
