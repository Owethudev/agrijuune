import { expect, test } from '@playwright/test';

for (const [language, label, confirmation] of [
  ['en', 'Remove access', 'Remove the team role for second@example.test?'],
  ['af', 'Verwyder toegang', 'Verwyder die spanrol vir second@example.test?'],
] as const) {
  for (const width of [390, 1280]) {
    test(`names the removal target and preserves cancellation (${language}, ${width})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.addInitScript((locale) => {
        sessionStorage.setItem('agrijuune:language', locale);
      }, language);
      // All writes run against the fixture's in-memory list, never a live service.
      await page.route('**/*', (route) => {
        if (new URL(route.request().url()).origin === 'http://127.0.0.1:4173')
          return route.continue();
        return route.abort();
      });
      await page.goto('/e2e/fixtures/team-removal.html');
      const first = page.getByRole('button', {
        name: `${label}: first@example.test`,
        exact: true,
      });
      const second = page.getByRole('button', {
        name: `${label}: second@example.test`,
        exact: true,
      });
      await expect(first).toBeVisible();
      await expect(second).toBeVisible();
      await expect(second).toHaveText(label);
      await second.focus();
      const cancelled = page.waitForEvent('dialog').then(async (dialog) => {
        expect(dialog.type()).toBe('confirm');
        const message = dialog.message();
        await dialog.dismiss();
        return message;
      });
      await second.press('Enter');
      expect(await cancelled).toContain(confirmation);
      expect(await cancelled).not.toContain('first@example.test');
      await expect(second).toBeFocused();
      await expect(first).toBeVisible();
      const accepted = page.waitForEvent('dialog').then(async (dialog) => {
        const message = dialog.message();
        await dialog.accept();
        return message;
      });
      await second.press('Enter');
      expect(await accepted).toContain(confirmation);
      await expect(second).toHaveCount(0);
      await expect(first).toBeVisible();
      await expect(page.locator('#team-members-heading')).toBeFocused();
    });
  }
}
