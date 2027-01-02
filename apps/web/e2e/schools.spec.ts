import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  confirmEmail,
  emailedLink,
  makeClass,
  openTeacherSignUp,
  stamp,
  teacherWithClass,
} from './account-helpers';

/**
 * Classes (D-172), on the live server's own code: a teacher opens a class, its
 * learners join with a code and a nickname, and the teacher sees their steps.
 */

/** A learner on a phone of their own joins the class. */
async function learner(browser: Browser, page: Page, code: string, nickname: string) {
  const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
  const phone = await context.newPage();
  await phone.goto('/join');
  await phone.getByTestId('join-code').fill(code.toLowerCase());
  await phone.getByTestId('join-pseudonym').fill(nickname);
  await phone.getByTestId('join-submit').click();
  await expect(phone.getByTestId('joined')).toBeVisible();
  const key = (await phone.getByTestId('learner-key').textContent())!.trim();
  return { phone, key };
}

/** What the lab sends when steps are finished, some minutes ago. */
const finish = (phone: Page, lessonId: string, steps: number, minutesAgo = 0) =>
  phone.evaluate(
    async ([id, n, at]) => {
      const events = Array.from({ length: n }, (_, step) => ({
        id: crypto.randomUUID(),
        lessonId: id,
        step,
        outcome: 'step-done',
        at,
      }));
      const answer = await fetch('/v1/progress', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ events }),
      });
      if (!answer.ok) throw new Error(`progress: ${answer.status}`);
    },
    [lessonId, steps, new Date(Date.now() - minutesAgo * 60_000).toISOString()] as const,
  );

const row = (page: Page, nickname: string) =>
  page.getByTestId('roster-learner').filter({ hasText: nickname });

test('a learner joins with a code and a nickname, and the teacher sees each step', async ({
  page,
  browser,
}) => {
  const code = await teacherWithClass(page, `teacher-${stamp()}@example.test`, 'সপ্তম ক');
  expect(code).toMatch(/^\w{4}-\w{4}$/);
  await expect(page.getByTestId('join-address')).toHaveText(/\/join$/);
  await expect(page.getByTestId('class-empty')).toBeVisible();
  await page.getByTestId('assign-lesson').selectOption('push-button');

  const { phone, key } = await learner(browser, page, code, 'তারা');
  expect(key).toMatch(/^\w{4}-\w{4}-\w{4}$/);
  // Nothing is asked for but the code and the name, and nothing is sold.
  await expect(phone.getByTestId('today-lesson')).toHaveAttribute('data-lesson', 'push-button');
  await phone.getByTestId('today-start').click();
  await expect(phone).toHaveURL(/\/lab\//);
  await finish(phone, 'push-button', 2);
  await phone.goto('/account');
  await expect(phone.getByTestId('learner-home')).toContainText('সপ্তম ক');
  await expect(phone.getByTestId('today-start')).toHaveText(/চালিয়ে যাও|Continue/);
  await expect(phone.getByTestId('to-pay')).toHaveCount(0);
  await expect(phone.getByTestId('plan-card')).toHaveCount(0);

  // The board asks again by itself; the page need not be loaded anew.
  await expect(row(page, 'তারা')).toHaveAttribute('data-steps', '2', { timeout: 20_000 });
  await expect(page.getByTestId('class-size')).toContainText(/১|1/);

  // Another lesson is today's now, and the earlier one can still be looked at.
  await page.getByTestId('assign-lesson').selectOption('repair-3');
  await expect(row(page, 'তারা')).toHaveAttribute('data-steps', '0');
  await page.getByTestId('class-earlier').getByRole('button').nth(1).click();
  await expect(row(page, 'তারা')).toHaveAttribute('data-steps', '2');
  await phone.reload();
  await expect(phone.getByTestId('today-lesson')).toHaveAttribute('data-lesson', 'repair-3');
  await expect(phone.getByTestId('assigned-lessons').getByRole('listitem')).toHaveCount(1);
  await phone.context().close();
});

test('the board says when several are on the same step for long', async ({ page, browser }) => {
  const code = await teacherWithClass(page, `stuck-${stamp()}@example.test`, 'অষ্টম ক');
  await page.getByTestId('assign-lesson').selectOption('push-button');
  await expect(page.getByTestId('assign-lesson')).toHaveValue('push-button');
  for (const nickname of ['বাঘ', 'মেঘনা']) {
    const { phone } = await learner(browser, page, code, nickname);
    await finish(phone, 'push-button', 2, 6);
    await phone.context().close();
  }
  await page.reload();
  await expect(page.getByTestId('class-note')).toHaveAttribute('data-stuck', 'true');
  await expect(page.getByTestId('class-note')).toContainText(/৩ নম্বর|step 3/);
});

test('a wrong code and a nickname in use are explained', async ({ page, browser }) => {
  const code = await teacherWithClass(page, `names-${stamp()}@example.test`, 'ষষ্ঠ ক');
  const { phone, key } = await learner(browser, page, code, 'নদী');
  await phone.getByTestId('joined-continue').click();
  await phone.getByTestId('sign-out').click();
  await phone.goto('/join');
  await phone.getByTestId('join-code').fill('AAAA-AAAA');
  await phone.getByTestId('join-pseudonym').fill('নদী');
  await phone.getByTestId('join-submit').click();
  await expect(phone.getByTestId('account-problem')).toBeVisible();
  await expect(phone.getByTestId('key-input')).toHaveCount(0);
  await phone.getByTestId('join-code').fill(code);
  await phone.getByTestId('join-submit').click();
  // Someone has the name: it may be this learner, who then needs the key.
  await expect(phone.getByTestId('account-problem')).toContainText('নদী');
  await phone.getByTestId('key-input').fill(code);
  await phone.getByTestId('key-submit').click();
  await expect(phone.getByTestId('account-problem').last()).toContainText('XXXX-XXXX-XXXX');
  await phone.getByTestId('key-input').fill(key);
  await phone.getByTestId('key-submit').click();
  await expect(phone.getByTestId('learner-home')).toBeVisible();
  await phone.context().close();
});

test('a lost key, a move to another class, and taking a learner out', async ({ page, browser }) => {
  const code = await teacherWithClass(page, `keys-${stamp()}@example.test`, 'সপ্তম ক');
  const { phone, key } = await learner(browser, page, code, 'নদী');
  const signInWith = async (value: string) => {
    await phone.context().clearCookies();
    await phone.goto('/join');
    await phone.getByTestId('have-key').click();
    await phone.getByTestId('key-input').fill(value);
    await phone.getByTestId('key-submit').click();
  };
  await signInWith(key);
  await expect(phone.getByTestId('learner-home')).toBeVisible();

  await makeClass(page, 'সপ্তম খ');
  const room = (name: string) => page.getByTestId('class-item').filter({ hasText: name });
  await room('সপ্তম ক').click();
  await row(page, 'নদী').getByTestId('learner-open').click();
  await page.getByTestId('new-learner-key-ask').click();
  await page.getByTestId('confirm-new-learner-key').click();
  const fresh = (await page.getByTestId('new-learner-key').textContent())!.trim();
  await signInWith(key);
  await expect(phone.getByTestId('account-problem')).toBeVisible();
  await signInWith(fresh);
  await expect(phone.getByTestId('learner-home')).toContainText('সপ্তম ক');

  await page.getByTestId('move-to').selectOption({ label: 'সপ্তম খ' });
  await expect(page.getByTestId('class-empty')).toBeVisible();
  await room('সপ্তম খ').click();
  await row(page, 'নদী').getByTestId('learner-open').click();
  await page.getByTestId('learner-remove').click();
  await page.getByTestId('confirm-remove').click();
  await expect(page.getByTestId('class-empty')).toBeVisible();
  await signInWith(fresh);
  await expect(phone.getByTestId('account-problem')).toBeVisible();
  await phone.context().close();
});

test('a new code stops the old one, and a class can be ended', async ({ page, browser }) => {
  const code = await teacherWithClass(page, `codes-${stamp()}@example.test`, 'নবম ক');
  await page.getByTestId('class-new-code-ask').click();
  await page.getByTestId('class-new-code').click();
  await expect(page.getByTestId('join-code-shown')).not.toHaveText(code);
  const fresh = (await page.getByTestId('join-code-shown').textContent())!.trim();
  const { phone } = await learner(browser, page, fresh, 'ঢেউ');
  await page.getByTestId('class-end').click();
  await page.getByTestId('class-end-confirm').click();
  await expect(page.getByTestId('new-class')).toBeVisible();
  // The learner still has their account, in no class now.
  await phone.getByTestId('joined-continue').click();
  await expect(phone.getByTestId('learner-home')).not.toContainText('নবম ক');
  await phone.context().close();
});

test('a school waits for the lab’s approval before it has classes', async ({ page }) => {
  const email = `waits-${stamp()}@example.test`;
  await page.route('**/v1/me', async (route) => {
    const answer = await route.fetch();
    const me = (await answer.json()) as { schools?: { schoolStatus: string }[] };
    me.schools?.forEach((school) => (school.schoolStatus = 'pending'));
    await route.fulfill({ response: answer, json: me });
  });
  await page.goto('/account');
  await openTeacherSignUp(page);
  await page.getByTestId('teacher-name').fill('রিনা আপা');
  await page.getByTestId('teacher-school').fill('অপেক্ষা বিদ্যালয়');
  await page.getByTestId('teacher-email').fill(email);
  await page.getByTestId('teacher-password').fill('a long pass phrase');
  await page.getByTestId('teacher-submit').click();
  await confirmEmail(page, email);
  await expect(page.getByTestId('school-waiting')).toContainText('অপেক্ষা বিদ্যালয়');
  await expect(page.getByTestId('new-class')).toHaveCount(0);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('an adult with an account asks for classes; the school invites another teacher', async ({
  page,
  browser,
}) => {
  const email = `adult-${stamp()}@example.test`;
  await page.goto('/account');
  await page.getByTestId('entry-new').click();
  await page.getByTestId('adult-name').fill('প্রধান শিক্ষক');
  await page.getByTestId('adult-email').fill(email);
  await page.getByTestId('adult-phone').fill('01712345678');
  await page.getByTestId('adult-next').click();
  await page.getByTestId('adult-password').fill('a long pass phrase');
  await page.getByTestId('adult-password-again').fill('a long pass phrase');
  await page.getByTestId('adult-submit').click();
  await page.goto(await emailedLink(page, email, 'verify'));
  await page.getByTestId('verify-submit').click();
  await page.getByTestId('ask-classes').locator('summary').click();
  await page.getByTestId('ask-school').fill('আমন্ত্রণ বিদ্যালয়');
  await page.getByTestId('ask-submit').click();
  await expect(page.getByTestId('new-class')).toBeVisible();

  await page.getByTestId('teacher-tab-school').click();
  await expect(page.getByTestId('school-teacher')).toHaveCount(1);
  await page.getByTestId('invite-teacher').click();
  const invite = (await page.getByTestId('invite-code-shown').textContent())!.trim();

  const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
  const other = await context.newPage();
  await other.goto('/account');
  await openTeacherSignUp(other);
  await other.getByTestId('teacher-name').fill('অতিথি');
  await other.getByTestId('teacher-invited').click();
  await other.getByTestId('teacher-invite').fill(invite);
  const guestEmail = `guest-${stamp()}@example.test`;
  await other.getByTestId('teacher-email').fill(guestEmail);
  await other.getByTestId('teacher-password').fill('a long pass phrase');
  await other.getByTestId('teacher-submit').click();
  await confirmEmail(other, guestEmail);
  await expect(other.getByTestId('new-class')).toBeVisible();
  // A teacher here, not its admin; and the code is used up.
  await other.getByTestId('teacher-tab-school').click();
  await expect(other.getByTestId('school-teachers')).toHaveCount(0);
  await other.getByTestId('join-school-code').fill(invite);
  await other.getByTestId('join-school-submit').click();
  await expect(other.getByTestId('account-problem')).toBeVisible();
  await context.close();

  await page.reload();
  await page.getByTestId('teacher-tab-school').click();
  const guest = page.getByTestId('school-teacher').filter({ hasText: 'অতিথি' });
  await guest.getByTestId('remove-teacher').click();
  await guest.getByTestId('confirm-remove-teacher').click();
  await expect(page.getByTestId('school-teacher')).toHaveCount(1);
});

test('a learner with an account of their own joins a class on it', async ({ page, browser }) => {
  const name = `akash${Date.now() % 1e9}`;
  const guardian = `guardian-${stamp()}@example.test`;
  await page.goto('/account');
  await page.getByTestId('entry-new').click();
  await page.getByTestId('new-learner').click();
  await page.getByTestId('learner-pseudonym').fill('আকাশ');
  await page.getByTestId('learner-username').fill(name);
  await page.getByTestId('learner-guardian').fill(guardian);
  await page.getByTestId('learner-next').click();
  await page.getByTestId('learner-password').fill('a long pass phrase');
  await page.getByTestId('learner-password-again').fill('a long pass phrase');
  await page.getByTestId('learner-submit').click();
  await expect(page.getByTestId('check-email')).toBeVisible();
  await page.goto(await emailedLink(page, guardian, 'approve'));
  await page.getByTestId('approve-confirm').check();
  await page.getByTestId('approve-submit').click();
  await expect(page.getByTestId('approved')).toBeVisible();
  await page.goto('/account?start=sign-in');
  await page.getByTestId('signin-identifier').fill(name);
  await page.getByTestId('signin-password').fill('a long pass phrase');
  await page.getByTestId('signin-submit').click();

  const elsewhere = await browser.newContext({ baseURL: new URL(page.url()).origin });
  const code = await teacherWithClass(
    await elsewhere.newPage(),
    `t-${stamp()}@example.test`,
    'অষ্টম ক',
  );
  await elsewhere.close();
  await page.getByTestId('learner-class-code').fill(code);
  await page.getByTestId('learner-class-submit').click();
  await expect(page.getByTestId('learner-home')).toContainText('অষ্টম ক');
  // No key: this learner signs in with their name and password.
  await expect(page.getByTestId('learner-key')).toHaveCount(0);
  await expect(page.getByTestId('new-own-key')).toHaveCount(0);
});
