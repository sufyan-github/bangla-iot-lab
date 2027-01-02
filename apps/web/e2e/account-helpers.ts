import { expect, type Page } from '@playwright/test';

/** Steps on the account page that several browser tests share. */

/** After signing up: open the link the email brought, which confirms it and signs in. */
export async function confirmEmail(page: Page, email: string) {
  await expect(page.getByTestId('check-email')).toBeVisible();
  await page.goto(await emailedLink(page, email.toLowerCase(), 'verify'));
  await page.getByTestId('verify-submit').click();
  await expect(page.getByTestId('nav-account')).not.toContainText(/লগইন|Log in/);
}

/** From the signed-out account page to the teacher's sign-up form. */
export async function openTeacherSignUp(page: Page) {
  await page.getByTestId('entry-new').click();
  await page.getByTestId('new-teacher').click();
}

/** Signs a new teacher up on the page and makes a class; returns the class's join code. */
export async function teacherWithClass(
  page: Page,
  email: string,
  className: string,
  schoolName = 'বিদ্যালয়',
) {
  await page.goto('/account');
  await openTeacherSignUp(page);
  await page.getByTestId('teacher-name').fill('শিক্ষক');
  await page.getByTestId('teacher-school').fill(schoolName);
  await page.getByTestId('teacher-email').fill(email);
  await page.getByTestId('teacher-password').fill('a long pass phrase');
  await page.getByTestId('teacher-submit').click();
  await confirmEmail(page, email);
  return makeClass(page, className);
}

/** Makes a class, the teacher's first or another; returns its join code. */
export async function makeClass(page: Page, className: string) {
  const another = page.getByTestId('class-add');
  await expect(another.or(page.getByTestId('new-class'))).toBeVisible();
  if (await another.isVisible()) await another.click();
  await page.getByTestId('class-name').fill(className);
  await expect(page.getByTestId('class-submit')).toBeDisabled();
  await page.getByTestId('class-consent').check();
  await page.getByTestId('class-submit').click();
  await expect(page.getByTestId('class-board')).toContainText(className);
  return (await page.getByTestId('join-code-shown').textContent())!.trim();
}

/**
 * The newest link the API's local mailbox holds for an address: the path and
 * token, to open on the web page. Needs the API started with DEV_MAILBOX=1.
 */
export async function emailedLink(
  page: Page,
  to: string,
  kind: 'verify' | 'approve' | 'reset' | 'close',
) {
  const api = process.env.E2E_API_URL ?? 'http://127.0.0.1:4000';
  let link = '';
  await expect
    .poll(async () => {
      const answer = await page.request.get(`${api}/v1/dev/mail?to=${encodeURIComponent(to)}`);
      const { messages } = (await answer.json()) as { messages: { text: string }[] };
      const text = messages.at(-1)?.text ?? '';
      link = new RegExp(`/account/${kind}#[\\w-]+`).exec(text)?.[0] ?? '';
      return link;
    })
    .not.toBe('');
  return link;
}

export const stamp = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
