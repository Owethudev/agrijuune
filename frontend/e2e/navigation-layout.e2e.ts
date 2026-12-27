import { expect, test } from '@playwright/test';

for (const locale of ['en', 'af']) {
  for (const path of [
    '/',
    '/services',
    '/about',
    '/faq',
    '/privacy',
    '/team/sign-in',
    '/not-found',
  ]) {
    test(`navigation remains usable at tablet and desktop widths: ${path} (${locale})`, async ({
      page,
    }) => {
      await page.addInitScript((language) => {
        sessionStorage.setItem('agrijuune:language', language);
      }, locale);
      await page.setViewportSize({ width: 768, height: 844 });
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const navigation = page.locator('#primary-navigation');
      const toggle = page.locator('.navigation-toggle');
      const languageSelect = navigation.locator('select');
      for (const width of [768, 800, 959, 960, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        const isCompact = await toggle.isVisible();
        if (isCompact) {
          await toggle.press('Enter');
          await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        }

        await expect(navigation).toBeVisible();
        await expect(languageSelect).toBeInViewport({ ratio: 1 });
        for (const link of await navigation.locator('a').all()) {
          await expect(link).toBeInViewport({ ratio: 1 });
        }
        await expect
          .poll(() =>
            page
              .locator('html')
              .evaluate((element) => element.scrollWidth - element.clientWidth),
          )
          .toBeLessThanOrEqual(0);
        if (isCompact) {
          await languageSelect.press('Escape');
          await expect(toggle).toBeFocused();
          await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        }
      }
    });
  }
}
