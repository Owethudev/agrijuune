import { expect, test } from '@playwright/test';

for (const { path, hash } of [
  { path: '/', hash: '#platform-demo' },
  { path: '/', hash: '#divisions' },
  { path: '/', hash: '#interest' },
  { path: '/faq', hash: '#main-content' },
]) {
  for (const language of ['en', 'af']) {
    test(`mobile fragment history restores focus for ${path}${hash} (${language})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addInitScript((locale) => {
        sessionStorage.setItem('agrijuune:language', locale);
      }, language);
      await page.goto(path);
      await page.locator(`a[href="${hash}"]`).first().press('Enter');
      await expect(page).toHaveURL(new RegExp(hash + '$'));
      await page.goBack();
      await expect(page).toHaveURL(new RegExp(path + '$'));

      const menu = page.locator('.navigation-toggle');
      await menu.press('Enter');
      await expect(menu).toHaveAttribute('aria-expanded', 'true');
      const link = page.locator('#primary-navigation a[href="/about"]');
      await link.focus();
      await expect(link).toBeFocused();

      await page.goForward();
      await expect(page).toHaveURL(new RegExp(hash + '$'));
      await expect(menu).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator(hash)).toBeFocused();
      await expect(page.locator(hash)).toBeInViewport();
    });
  }
}
