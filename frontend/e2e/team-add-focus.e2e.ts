import { expect, test } from '@playwright/test';

for (const [language, label, emailLabel, existingError] of [
  [
    'en',
    'Add team member',
    'Team member email',
    'That email already has team access.',
  ],
  [
    'af',
    'Voeg spanlid by',
    'Spanlid se e-posadres',
    'Daardie e-posadres het reeds spantoegang.',
  ],
] as const) {
  for (const width of [390, 1280]) {
    test(`preserves keyboard focus on a failed and retried team addition (${language}, ${width})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.addInitScript((locale) => {
        sessionStorage.setItem('agrijuune:language', locale);
      }, language);
      // The dev-only fixture stores fictional accounts in memory, never Supabase.
      await page.route('**/*', (route) => {
        if (new URL(route.request().url()).origin === 'http://127.0.0.1:4173')
          return route.continue();
        return route.abort();
      });
      await page.goto('/e2e/fixtures/team-removal.html');
      const email = page.getByRole('textbox', {
        name: emailLabel,
        exact: true,
      });
      const add = page.getByRole('button', { name: label, exact: true });
      await expect(add).toBeEnabled();
      await email.fill('first@example.test');
      await add.press('Enter');
      await expect(page.getByRole('alert')).toHaveText(existingError);
      await expect(email).toHaveValue('first@example.test');
      await expect(email).toBeFocused();
      await email.fill('third@example.test');
      await email.press('Enter');
      await expect(
        page.getByText('third@example.test', { exact: true }),
      ).toBeVisible();
      await expect(email).toHaveValue('');
      await expect(email).toBeFocused();
      await expect(add).toBeEnabled();
    });
  }
}
