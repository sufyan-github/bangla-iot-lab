import { ledCircuitExample } from '@banglalab/shared';
import { expect, test, type Page } from '@playwright/test';

/** Visitors (D-150): the lab is open to look round, and asks for an account when work starts. */

const prompt = (page: Page) => page.getByTestId('account-prompt');

test('the home page is open, and making a circuit asks for an account', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('visitor-guide')).toBeVisible();
  await expect(page.getByTestId('project-list')).toHaveCount(0);

  await page.getByTestId('visitor-first').click();
  await expect(prompt(page)).toBeVisible();
  await expect(page.getByTestId('prompt-new')).toHaveAttribute(
    'href',
    '/account?start=new&next=%2Fstart%2Flesson%2Fesp32-blink',
  );
  // Looking on is always possible.
  await page.getByTestId('prompt-later').click();
  await expect(prompt(page)).toBeHidden();
  await expect(page).toHaveURL('/');
});

test('the first circuit on the home page answers its switch, by finger or key (D-165)', async ({
  page,
  isMobile,
}) => {
  await page.goto('/');
  const circuit = page.getByTestId('first-circuit');
  const says = page.getByTestId('first-says');
  const lever = page.getByTestId('first-switch');
  await expect(circuit).toBeInViewport(isMobile ? { ratio: 0.5 } : { ratio: 1 });
  const before = await says.textContent();
  if (isMobile) await lever.tap();
  else await lever.click();
  await expect(circuit).toHaveAttribute('data-on', 'true');
  await expect(lever).toHaveAttribute('aria-checked', 'true');
  await expect(says).toContainText('জ্বলেছে');
  await lever.focus();
  await page.keyboard.press('Space');
  await expect(circuit).toHaveAttribute('data-on', 'false');
  await expect(says).not.toHaveText(before!);
  await expect(says).not.toContainText('জ্বলেছে');
});

test('each kind of visitor has a way in, and a project opens at its lesson (D-165)', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('way-new').click();
  await expect(prompt(page)).toBeVisible();
  await page.getByTestId('prompt-later').click();
  await page.getByTestId('way-kit').click();
  await expect(page).toHaveURL('/lessons');
  await page.goBack();
  await page.getByTestId('home-logic').click();
  await expect(page.getByTestId('logic-lab')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('visitor-project')).toHaveCount(4);
  await page.getByTestId('visitor-project').first().click();
  const name = decodeURIComponent(new URL(page.url()).hash.slice(1));
  await expect(page.locator(`[data-lesson="${name}"]`)).toBeInViewport();
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 760 });
    await page.goto('/');
    await expect(page.getByTestId('first-circuit')).toBeVisible();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(wide, String(width)).toBeLessThanOrEqual(width);
  }
});

test('an example runs as it is, and changing it asks for an account', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('open-example-uno').click();
  await expect(page).toHaveURL('/try/uno');
  await expect(page.getByTestId('run')).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('make-own').click();
  await expect(page.getByTestId('prompt-new')).toHaveAttribute(
    'href',
    '/account?start=new&next=%2Ftry%2Funo',
  );
  await page.keyboard.press('Escape');
  await expect(prompt(page)).toBeHidden();

  // The program can be read, not typed into.
  await page.getByTestId('tab-code').click();
  const code = page.getByTestId('code');
  await expect(code).toContainText('digitalWrite');
  const before = await code.textContent();
  await code.click();
  await page.keyboard.type('x');
  await expect(prompt(page)).toBeVisible();
  await page.getByTestId('prompt-later').click();
  expect(await code.textContent()).toBe(before);

  // Nothing was kept on the device.
  const kept = await page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('banglalab');
        open.onerror = () => reject(new Error('no database'));
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains('projects')) return resolve(0);
          const count = db.transaction('projects').objectStore('projects').count();
          count.onsuccess = () => resolve(count.result);
        };
      }),
  );
  expect(kept).toBe(0);
});

test('dragging a part or pulling a wire in an example asks too, and moves nothing', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'pulled with a mouse');
  await page.goto('/try/uno');
  await expect(page.getByTestId('run')).toHaveAttribute('aria-pressed', 'true');
  // Stopped, so that nothing on the board changes by itself.
  await page.getByTestId('run').click();
  const part = page.locator('[data-part="R1"]');
  const wires = page.locator('[data-wire]');
  // Its middle: the mark round a chosen part makes the box bigger, not elsewhere.
  const middle = async () => {
    const box = (await part.boundingBox())!;
    return [box.x + box.width / 2, box.y + box.height / 2] as const;
  };
  const before = await middle();
  const count = await wires.count();
  const drag = async (x: number, y: number) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 90, { steps: 6 });
    await page.mouse.up();
  };
  const grip = (await page.locator('[data-hit="R1"]').first().boundingBox())!;
  await drag(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await expect(prompt(page)).toBeVisible();
  await page.getByTestId('prompt-later').click();
  const after = await middle();
  expect(Math.hypot(after[0] - before[0], after[1] - before[1])).toBeLessThan(2);

  // Out of a free hole of the breadboard, two rows under the resistor's middle (24 units a row).
  const pitch = await page.evaluate(
    () => 24 * document.querySelector<SVGSVGElement>('svg[role="img"]')!.getScreenCTM()!.a,
  );
  await drag(grip.x + grip.width / 2, grip.y + grip.height / 2 + 2 * pitch);
  await expect(prompt(page)).toBeVisible();
  await page.getByTestId('prompt-later').click();
  await expect(page.getByTestId('wire-preview')).toHaveCount(0);

  await page.getByTestId('tool-wire').click();
  await expect(prompt(page)).toBeVisible();
  await page.getByTestId('prompt-later').click();
  await expect(prompt(page)).toBeHidden();
  expect(await wires.count()).toBe(count);
});

test('lessons can be browsed; starting one asks for an account and names the lesson', async ({
  page,
}) => {
  await page.goto('/lessons');
  await page.getByTestId('lesson-start').first().click();
  await expect(prompt(page)).toBeVisible();
  await expect(page.getByTestId('prompt-new')).toHaveAttribute('href', /next=%2Fstart%2Flesson%2F/);
});

test('an equation works for all; the logic sheet asks, and the equation comes back', async ({
  page,
}) => {
  await page.goto('/logic?eq=' + encodeURIComponent("Y = A'B"));
  await expect(page.getByTestId('logic-equation')).toHaveValue("Y = A'B");
  await expect(page.getByTestId('logic-original')).toBeVisible();
  await page.getByTestId('logic-open-original').click();
  await expect(prompt(page)).toBeVisible();
  const href = (await page.getByTestId('prompt-new').getAttribute('href'))!;
  const next = new URL(href, 'http://lab.test').searchParams.get('next')!;
  expect(new URL(next, 'http://lab.test').searchParams.get('eq')).toBe("Y = A'B");
});

test('a page of work still asks when its address is opened', async ({ page }) => {
  await page.goto('/lab/00000000-0000-4000-8000-000000000000');
  await expect(page.getByTestId('sign-in-wall')).toBeVisible();
  await page.goto('/start/new');
  await expect(page.getByTestId('sign-in-wall')).toBeVisible();
});

test('signing up takes two pages: who you are, then a password typed twice', async ({ page }) => {
  let sent: Record<string, unknown> | undefined;
  await page.route('**/v1/auth/register', async (route) => {
    sent = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({ status: 202, json: { ok: true } });
  });
  await page.goto('/account?start=new&next=%2Fstart%2Fnew');
  await page.getByTestId('adult-name').fill('রহিম');
  await page.getByTestId('adult-email').fill('rahim@example.test');
  await page.getByTestId('adult-phone').fill('01212345678');
  await page.getByTestId('adult-next').click();
  await expect(page.getByTestId('account-problem')).toBeVisible();
  await page.getByTestId('adult-phone').fill('০১৭১২৩৪৫৬৭৮');
  await page.getByTestId('adult-next').click();

  await page.getByTestId('adult-password').fill('a long pass phrase');
  await page.getByTestId('show-password').click();
  await expect(page.getByTestId('adult-password')).toHaveAttribute('type', 'text');
  await page.getByTestId('adult-password-again').fill('a different phrase');
  await page.getByTestId('adult-submit').click();
  await expect(page.getByTestId('passwords-differ')).toBeVisible();
  expect(sent).toBeUndefined();

  // Going back keeps what was typed on the first page.
  await page.getByTestId('signup-back').click();
  await expect(page.getByTestId('adult-name')).toHaveValue('রহিম');
  await page.getByTestId('adult-next').click();
  await page.getByTestId('adult-password').fill('a long pass phrase');
  await page.getByTestId('adult-password-again').fill('a long pass phrase');
  await page.getByTestId('adult-submit').click();
  await expect(page.getByTestId('check-email')).toBeVisible();
  expect(sent).toMatchObject({ email: 'rahim@example.test', displayName: 'রহিম', adult: true });
  // The password itself never leaves the page.
  expect(JSON.stringify(sent)).not.toContain('pass phrase');
  expect(await page.evaluate(() => localStorage.getItem('banglalab.next'))).toContain('/start/new');
});

test('what the lab keeps of people can be read before signing up (D-157)', async ({
  page,
  isMobile,
}) => {
  await page.goto('/account?start=new');
  const link = page.getByTestId('signup-privacy');
  await expect(link).toHaveAttribute('target', '_blank'); // the form is not lost
  await expect(link).toHaveAttribute('href', '/privacy');
  await page.getByTestId('new-learner').click();
  await expect(page.getByTestId('signup-privacy')).toBeVisible();

  await page.goto('/');
  if (isMobile) await page.getByTestId('menu').click();
  await page.getByTestId('nav-privacy').first().click();
  await expect(page).toHaveURL('/privacy');
  await expect(page.getByTestId('privacy').locator('h2')).toHaveCount(7);
  await expect(page.getByTestId('privacy-contact')).toHaveAttribute('href', /^mailto:/);
});

test('nothing for teachers or classes is offered while schools are closed (D-158)', async ({
  page,
}) => {
  const schools = page.locator(
    '[data-testid="entry-class"], [data-testid="signin-class"], [data-testid="new-teacher"], [data-testid="join-code"]',
  );
  await page.goto('/account');
  await expect(page.getByTestId('entry')).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/ক্লাস|শিক্ষক|বিদ্যালয়/);
  await page.getByTestId('entry-sign-in').click();
  await expect(page.getByTestId('sign-in-form')).toBeVisible();
  await expect(schools).toHaveCount(0);
  await page.getByTestId('signin-forgot').click();
  await expect(page.locator('main')).not.toContainText(/ক্লাস|শিক্ষক/);

  // An old link to the class form opens the page's start.
  await page.goto('/account?start=class');
  await expect(page.getByTestId('entry')).toBeVisible();
  await page.goto('/account?start=new');
  await expect(page.getByTestId('new-learner')).toBeVisible();
  await expect(schools).toHaveCount(0);
  await page.goto('/account/guardian');
  await expect(page.getByTestId('guardian-submit')).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/ক্লাস|শিক্ষক/);
});

test('a learner’s own page offers no class to join while schools are closed (D-158)', async ({
  page,
}) => {
  await page.route('**/v1/**', (route) => route.fulfill({ status: 404, json: { error: 'x' } }));
  await page.route('**/v1/me', (route) =>
    route.fulfill({
      json: {
        user: {
          id: '00000000-0000-4000-8000-000000000001',
          kind: 'learner',
          displayName: 'তারা',
          locale: 'bn',
          ownAccount: true,
          account: 'individual',
          username: 'tara',
          platformRole: null,
          plan: 'free',
        },
        schools: [],
        classes: [],
      },
    }),
  );
  await page.goto('/account');
  await expect(page.getByTestId('learner-home')).toBeVisible();
  await expect(page.getByTestId('security-card')).toBeVisible();
  await expect(page.getByTestId('learner-join-class')).toHaveCount(0);
});

test('someone at the old address is sent to the same page of the lab’s own (D-159)', async ({
  browser,
  baseURL,
}) => {
  const old = 'https://lab.old.workers.dev';
  const home = 'https://lab.example.test';
  const context = await browser.newContext({ serviceWorkers: 'block' });
  // Both addresses serve this build; the server names the lab's own.
  await context.route(/^https:\/\/lab\./, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/v1/site') return route.fulfill({ json: { origin: home } });
    if (url.pathname.startsWith('/v1/')) return route.fulfill({ status: 401, json: {} });
    const response = await route.fetch({ url: baseURL + url.pathname + url.search });
    return route.fulfill({ response });
  });
  const page = await context.newPage();
  await page.goto(`${old}/logic?eq=A%2BB`);
  await expect(page).toHaveURL(`${home}/logic?eq=A%2BB`);
  await expect(page.getByTestId('logic-equation')).toHaveValue('A+B');

  // With no answer from the server, the lab opens where it is.
  await context.route('**/v1/site', (route) => route.abort());
  await page.goto(`${old}/lessons`);
  await expect(page.getByTestId('lesson-start').first()).toBeVisible();
  await expect(page).toHaveURL(`${old}/lessons`);
  await context.close();
});

test('the logic lab is in the menu, and the menu fits every screen', async ({ page, isMobile }) => {
  await page.goto('/');
  if (isMobile) await page.getByTestId('menu').click();
  await page.getByTestId('nav-logic').first().click();
  await expect(page).toHaveURL('/logic');
  await expect(page.getByTestId('logic-lab')).toBeVisible();
  if (isMobile) return;
  // The lab's owner has one item more, and a name in place of the two buttons.
  const owner = {
    user: {
      id: '00000000-0000-4000-8000-000000000002',
      kind: 'adult',
      displayName: 'মো. আব্দুল করিম চৌধুরী',
      locale: 'bn',
      account: 'individual',
      username: null,
      platformRole: 'platform_admin',
      plan: 'free',
    },
    schools: [],
    classes: [],
  };
  for (const who of ['visitor', 'owner']) {
    if (who === 'owner') {
      await page.route('**/v1/**', (route) => route.fulfill({ status: 404, json: {} }));
      await page.route('**/v1/me', (route) => route.fulfill({ json: owner }));
      await page.reload();
      await expect(page.getByTestId('nav-owner')).toHaveCount(1);
    }
    for (const language of ['bn', 'en']) {
      for (const width of [768, 1024, 1100, 1280]) {
        await page.setViewportSize({ width, height: 760 });
        // Nothing sticks out of the page, and no item lies over the buttons at the end.
        const { wide, clear } = await page.evaluate(() => {
          const items = [...document.querySelectorAll('header nav a')].filter(
            (a) => a.getBoundingClientRect().width > 0,
          );
          const end = document.querySelector('header .ml-auto')!.firstElementChild!;
          return {
            wide: document.documentElement.scrollWidth,
            clear:
              end.getBoundingClientRect().left -
              Math.max(0, ...items.map((a) => a.getBoundingClientRect().right)),
          };
        });
        expect(wide, `${who}, ${language} at ${width}`).toBeLessThanOrEqual(width);
        expect(clear, `${who}, ${language} at ${width}`).toBeGreaterThanOrEqual(0);
      }
      await page.getByTestId('language').click();
    }
  }
});

test('numbers are open to all; running one in a circuit asks, and it comes back (D-161)', async ({
  page,
}) => {
  await page.goto('/logic?tab=numbers');
  await page.getByTestId('numbers-input').fill('77');
  await expect(page.getByTestId('numbers-as-16')).toHaveText('4D');
  await page.getByTestId('numbers-open-number').click();
  await expect(prompt(page)).toBeVisible();
  const href = (await page.getByTestId('prompt-new').getAttribute('href'))!;
  await page.goto(new URL(href, 'http://lab.test').searchParams.get('next')!);
  await expect(page.getByTestId('numbers-input')).toHaveValue('77');
});

test('gates are open to all; running one on the sheet asks, and it comes back (D-162)', async ({
  page,
}) => {
  await page.goto('/logic?tab=gates');
  await page.getByTestId('gates-gate-NOR').click();
  await page.getByTestId('gates-inputs-3').click();
  await page.getByTestId('gates-to-sheet').click();
  await expect(prompt(page)).toBeVisible();
  const href = (await page.getByTestId('prompt-new').getAttribute('href'))!;
  await page.goto(new URL(href, 'http://lab.test').searchParams.get('next')!);
  await expect(page.getByTestId('gates-equation')).toHaveText("Y = (A + B + C)'");
});

test('practice, and starting from a table, are open to all (D-163)', async ({ page }) => {
  await page.goto('/logic');
  await page.getByTestId('logic-tab-practice').click();
  await page.getByTestId('practice-topic-gates').click();
  await page.getByTestId('practice-choice').first().click();
  await page.getByTestId('practice-check').click();
  await expect(page.getByTestId('practice-verdict')).toBeVisible();
  await page.getByTestId('logic-tab-equation').click();
  await page.getByTestId('logic-way-table').click();
  await page.getByTestId('table-use').click();
  await page.getByTestId('simplify-all').click();
  await expect(page.getByTestId('simplify-done')).toBeVisible();
  await expect(prompt(page)).toBeHidden();
});

test('the logic lab starts with a level, and a puzzle solved is kept (D-166)', async ({ page }) => {
  await page.goto('/logic');
  await page.getByTestId('start-switch-1').click();
  await expect(page.getByTestId('start-lamp')).toHaveAttribute('data-on', 'true');
  await page.getByTestId('start-step-puzzle').click();
  await expect(page.getByTestId('logic-puzzle-tab')).toHaveAttribute('data-puzzle', 'press');
  await page.getByTestId('puzzle-gate-AND').click();
  await expect(page.getByTestId('puzzle-says')).toHaveAttribute('data-done', 'true');
  // Running it on the sheet asks for an account, and comes back to the puzzle.
  await page.getByTestId('puzzle-to-sheet').click();
  await expect(prompt(page)).toBeVisible();
  const href = (await page.getByTestId('prompt-new').getAttribute('href'))!;
  await page.goto(new URL(href, 'http://lab.test').searchParams.get('next')!);
  await expect(page.getByTestId('puzzle-pick-press')).toHaveAttribute('data-solved', 'true');
  // So does the sheet, from the university's path.
  await page.getByTestId('logic-tab-start').click();
  await page.getByTestId('start-level-university').click();
  await page.getByTestId('start-step-sheet').click();
  await expect(prompt(page)).toBeVisible();
});

test('digital devices are open to all; running one on the sheet asks, and it comes back (D-167)', async ({
  page,
}) => {
  await page.goto('/logic?tab=devices');
  await page.getByTestId('devices-device-decoder').click();
  await page.getByTestId('devices-form-8').click();
  await page.getByTestId('device-in-C').click();
  await expect(page.getByTestId('device-out-D5')).toHaveAttribute('data-on', 'true');
  await page.getByTestId('device-to-sheet').click();
  await expect(prompt(page)).toBeVisible();
  const href = (await page.getByTestId('prompt-new').getAttribute('href'))!;
  await page.goto(new URL(href, 'http://lab.test').searchParams.get('next')!);
  await expect(page.getByTestId('logic-devices-tab')).toHaveAttribute('data-device', 'decoder');
  await expect(page.getByTestId('device-out-D7')).toBeVisible();
});

test('the first broken circuits are open to all, and the rest ask for an account (D-169)', async ({
  page,
}) => {
  await page.goto('/lessons?stage=repair');
  await page.getByTestId('repair-open-4').click();
  await expect(prompt(page)).toBeVisible();
  await expect(page.getByTestId('prompt-new')).toHaveAttribute('href', /next=%2Ffix%2F4$/);
  await page.getByTestId('prompt-later').click();
  // By its address too.
  await page.goto('/fix/4');
  await expect(prompt(page)).toBeVisible();
  await expect(page).toHaveURL('/lessons?stage=repair');

  // A free one may be changed without being asked.
  await page.goto('/fix/1');
  await page.getByTestId('run').click();
  await page.locator('[data-hit="LED1"]').click();
  await page.getByTestId('flip').first().click();
  await expect(page.getByTestId('repair')).toHaveAttribute('data-mended', 'true');
  await expect(prompt(page)).toBeHidden();
});

test('the foot of a page names the makers and a way to write, and the lab has none (D-170)', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('footer-makers').getByRole('listitem')).toHaveText([
    'ইকোটেক ইউথ অ্যালায়েন্স',
    'প্রজেক্ট নেক্সাস',
  ]);
  await expect(page.getByTestId('footer-mail')).toHaveAttribute('href', /^mailto:.+@.+/);
  await page.getByTestId('footer-licences').click();
  await expect(page).toHaveURL('/licences');
  // On a short page it is still at the foot of the window, and never over what is above it.
  for (const at of ['/licences', '/logic?tab=practice', '/glossary'])
    for (const width of [360, 820, 1366]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(at);
      const foot = page.getByTestId('footer');
      await foot.scrollIntoViewIfNeeded();
      const { gap, wide, over } = await foot.evaluate((e) => ({
        gap: window.innerHeight - e.getBoundingClientRect().bottom,
        over:
          e.previousElementSibling!.getBoundingClientRect().bottom - e.getBoundingClientRect().top,
        wide: document.documentElement.scrollWidth,
      }));
      expect(Math.abs(gap), `${at} at ${width}`).toBeLessThanOrEqual(1);
      expect(over, `${at} at ${width}`).toBeLessThanOrEqual(1);
      expect(wide).toBeLessThanOrEqual(width);
    }
  await page.goto('/try/uno');
  await expect(page.getByTestId('run')).toBeVisible();
  await expect(page.getByTestId('footer')).toHaveCount(0);
});

test('the wires of the first circuit stand out from the page, light and dark', async ({ page }) => {
  const light = (rgb: string) => {
    const [r, g, b] = rgb
      .match(/\d+/g)!
      .slice(0, 3)
      .map((v) => Number(v) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [
      number,
      number,
      number,
    ];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const [colorScheme, least] of [
    ['light', 1.5],
    ['dark', 4],
  ] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto('/');
    const [wire, band] = await page.evaluate(() => [
      getComputedStyle(document.querySelector('[data-testid="first-circuit"] path')!).stroke,
      getComputedStyle(document.querySelector('.band')!).backgroundColor,
    ]);
    const [a, b] = [light(wire!), light(band!)];
    const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    expect(contrast, colorScheme).toBeGreaterThanOrEqual(least);
  }
});

/** A server that keeps circuits and links as the real one answers (apps/edge-api), for these tests. */
async function shareServer(page: Page, signedIn: boolean) {
  const kept = { share: null as Record<string, unknown> | null, document: null as unknown };
  const user = {
    id: '00000000-0000-4000-8000-000000000003',
    kind: 'adult',
    displayName: 'নীলা',
    locale: 'bn',
    account: 'individual',
    username: null,
    platformRole: null,
    plan: 'free',
  };
  const project = '00000000-0000-4000-8000-0000000000aa';
  await page.route('**/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = route.request().postDataJSON() as Record<string, unknown> | null;
    const answer = (json: unknown, status = 200) => route.fulfill({ status, json });
    if (path === '/v1/me')
      return signedIn
        ? answer({ user, schools: [], classes: [] })
        : answer({ error: 'signed-out' }, 401);
    if (path === '/v1/projects' && body) return answer({ id: project, version: 1 }, 201);
    if (path === '/v1/projects') return answer({ projects: [] });
    if (path === `/v1/projects/${project}/share/close`) {
      kept.share = null;
      return answer({ ok: true });
    }
    if (path === `/v1/projects/${project}/share`) {
      if (body) {
        kept.share = {
          code: '7KQ2MXPA',
          copy: body.copy,
          name: body.name,
          updatedAt: new Date().toISOString(),
        };
        kept.document = body.document;
      }
      return answer({ share: kept.share });
    }
    if (path === '/v1/shared/7KQ2MXPA')
      return kept.share
        ? answer({
            copy: kept.share.copy,
            by: kept.share.name ? 'নীলা' : null,
            document: kept.document,
          })
        : answer({ error: 'link-closed' }, 404);
    if (path.startsWith('/v1/shared/')) return answer({ error: 'no-such-link' }, 404);
    return answer({ ok: true });
  });
  return kept;
}

test('a circuit is shared by a link, which can be closed (D-171)', async ({ page, isMobile }) => {
  const kept = await shareServer(page, true);
  await page.goto('/');
  await page.getByTestId('open-example-uno').click();
  await expect(page).toHaveURL(/\/lab\//);
  if (isMobile) await page.getByTestId('lab-more').click();
  await page.getByTestId('share').click();
  const box = page.getByTestId('share-window');
  await expect(box.getByTestId('share-made')).toHaveCount(0);
  await expect(box.getByTestId('share-name')).not.toBeChecked();
  await box.getByTestId('share-make').click();
  await expect(box.getByTestId('share-address')).toHaveValue(/\/s\/7KQ2MXPA$/);
  // A ready-made program is named by its text alone: the lab has the rest.
  const sent = kept.document as { programs: Record<string, { hex: unknown }>; name: string };
  expect(sent.programs.UNO1!.hex).toBeNull();
  await expect(box.getByTestId('share-not-uploaded')).toHaveCount(0);
  await expect(box.getByTestId('share-whatsapp')).toHaveAttribute('href', /wa\.me.*7KQ2MXPA/);
  await box.getByTestId('share-qr').click();
  await expect(box.getByTestId('share-qr-picture')).toBeVisible();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(wide).toBeLessThanOrEqual(page.viewportSize()!.width);
  await box.getByTestId('share-name').check();
  await box.getByTestId('share-copy').uncheck();
  await box.getByTestId('share-make').click();
  await expect(box.getByTestId('share-said')).not.toBeEmpty();
  expect(kept.share).toMatchObject({ name: true, copy: false });
  await box.getByTestId('share-stop').click();
  await expect(box.getByTestId('share-made')).toHaveCount(0);
  expect(kept.share).toBeNull();
  await page.goto('/s/7KQ2MXPA');
  await expect(page.getByTestId('shared-error')).toHaveAttribute('data-error', 'link-closed');
  await page.goto('/s/WRONG');
  await expect(page.getByTestId('shared-error')).toHaveAttribute('data-error', 'no-such-link');
});

const LINKED = {
  name: 'রাতের বাতি',
  circuit: ledCircuitExample(),
  // Not programs of anything on the board: left out, not run.
  programs: { GHOST: { source: 1 }, UNO9: { source: 'x' } },
};

test('a link runs for anyone, and changing it asks for an account and comes back to a copy (D-171)', async ({
  page,
}) => {
  const kept = await shareServer(page, false);
  kept.share = { code: '7KQ2MXPA', copy: true, name: true };
  kept.document = LINKED;
  await page.goto('/s/7KQ2MXPA');
  await expect(page.getByTestId('shared-by')).toContainText('নীলা');
  await page.getByTestId('run').click();
  await expect(page.locator('[data-part="LED1"]')).toHaveAttribute('data-led-state', 'on');
  await page.locator('[data-hit="LED1"]').click();
  await page.getByTestId('quick-flip').click();
  await expect(prompt(page)).toBeVisible();
  await expect(page.getByTestId('prompt-new')).toHaveAttribute(
    'href',
    /next=%2Fs%2F7KQ2MXPA%3Fcopy%3D1$/,
  );
  await expect(page.locator('[data-part="LED1"]')).toHaveAttribute('data-led-state', 'on');
  await page.getByTestId('prompt-later').click();

  // Signed in by then, the address makes the copy and opens it.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  const later = await shareServer(page, true);
  later.share = kept.share;
  later.document = LINKED;
  await page.goto('/s/7KQ2MXPA?copy=1');
  await expect(page).toHaveURL(/\/lab\//);
  await expect(page.getByTestId('project-name')).toHaveValue('রাতের বাতি');
  await page.locator('[data-hit="LED1"]').click();
  await page.getByTestId('quick-flip').click();
  await page.getByTestId('run').click();
  await expect(page.locator('[data-part="LED1"]')).toHaveAttribute('data-led-state', 'reversed');
  await page.goto('/');
  await expect(page.getByTestId('project-link')).toHaveCount(1);
});

test('a link that is only to look at says so, and one that is no circuit does not open (D-171)', async ({
  page,
}) => {
  const kept = await shareServer(page, true);
  kept.share = { code: '7KQ2MXPA', copy: false, name: false };
  kept.document = LINKED;
  await page.goto('/s/7KQ2MXPA');
  await expect(page.getByTestId('shared-strip')).toBeVisible();
  await expect(page.getByTestId('shared-copy')).toHaveCount(0);
  await page.locator('[data-hit="LED1"]').click();
  await page.getByTestId('quick-flip').click();
  await expect(page.getByTestId('notice')).toBeVisible();
  await expect(prompt(page)).toBeHidden();
  // Never copied by the address either.
  await page.goto('/s/7KQ2MXPA?copy=1');
  await expect(page.getByTestId('shared-strip')).toBeVisible();
  kept.document = { name: '<b>x</b>', circuit: { schemaVersion: 2, components: 'no' } };
  await page.goto('/s/7KQ2MXPA');
  await expect(page.getByTestId('shared-error')).toHaveAttribute('data-error', 'cannot-open');
});
