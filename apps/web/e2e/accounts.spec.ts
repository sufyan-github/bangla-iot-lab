import { expect, test } from '@playwright/test';
import { confirmEmail, openTeacherSignUp } from './account-helpers';

/** Saving to the account. Classes have their own run, against the live server: schools.spec.ts. */

test('a project saved to the cloud can be opened again on a device without it', async ({
  page,
}) => {
  const email = `cloud-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;
  await page.goto('/account');
  await openTeacherSignUp(page);
  await page.getByTestId('teacher-name').fill('শিক্ষক');
  await page.getByTestId('teacher-school').fill('বিদ্যালয়');
  await page.getByTestId('teacher-email').fill(email);
  await page.getByTestId('teacher-password').fill('a long pass phrase');
  await page.getByTestId('teacher-submit').click();
  await confirmEmail(page, email);
  await expect(page.getByTestId('sign-out')).toBeVisible();

  await page.goto('/');
  await page.getByTestId('open-example').click();
  await expect(page).toHaveURL(/\/lab\//);
  await page.goto('/');
  await page.getByTestId('save-cloud').first().click();
  await expect(page.getByTestId('save-cloud').first()).toHaveText(/হালনাগাদ|Update/);

  // Gone from this device, still in the cloud.
  page.once('dialog', (dialog) => void dialog.accept());
  await page
    .getByTestId('project-list')
    .getByRole('button', { name: /মুছ|Delete/ })
    .first()
    .click();
  await expect(page.getByTestId('cloud-list')).toBeVisible();
  await page.getByTestId('open-cloud').first().click();
  await expect(page).toHaveURL(/\/lab\//);
  // While the lab settles on a phone the part can be drawn in more than one layer at once.
  await expect(page.locator('[data-part="LED1"]').first()).toBeVisible();
});
