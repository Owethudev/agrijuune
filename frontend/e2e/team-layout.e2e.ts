import { expect, test } from '@playwright/test';

test('keeps the team sign-in form within a narrow viewport in both languages', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto('/team/sign-in');

  const card = page.locator('.team-card');
  const form = card.locator('form');
  const heading = card.getByRole('heading', { level: 1 });

  async function expectFormToFit() {
    await page.evaluate(() => document.fonts.ready);
    await expect(form.locator('input[type="email"]')).toBeVisible();
    await expect(form.locator('input[type="password"]')).toBeVisible();

    for (const container of [page.locator('html'), card, form]) {
      await expect
        .poll(() =>
          container.evaluate(
            (element) => element.scrollWidth - element.clientWidth,
          ),
        )
        .toBeLessThanOrEqual(0);
    }
  }

  await expect(heading).toHaveText('Team sign in');
  await expectFormToFit();

  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('combobox').selectOption('af');
  await page
    .getByRole('button', { name: 'Sluit kieslys', exact: true })
    .click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'af-ZA');
  await expect(heading).toHaveText('Spanaanmelding');
  await expectFormToFit();
});
