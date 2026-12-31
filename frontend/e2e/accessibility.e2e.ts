import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const publicRoutes = ['/', '/services', '/about', '/faq', '/privacy'] as const;
const wcagTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test('/team/sign-in has no automated WCAG 2.2 AA violations', async ({
  page,
}) => {
  await page.goto('/team/sign-in');

  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();

  expect(results.violations).toEqual([]);
});

for (const route of publicRoutes) {
  test(`${route} has no automated WCAG 2.2 AA violations`, async ({ page }) => {
    await page.goto(route);

    const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();

    expect(results.violations).toEqual([]);
  });
}

test('menu, demo and enquiry validation states remain accessible', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  await page.getByRole('button', { name: 'Menu' }).click();
  let results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations).toEqual([]);

  await page.getByRole('button', { name: 'Start demo' }).focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('dialog', { name: 'Your Farm Operations Dashboard' }),
  ).toBeVisible();
  results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations).toEqual([]);
  await page.keyboard.press('Escape');
  await page
    .getByRole('heading', { name: 'Demo and data limits' })
    .scrollIntoViewIfNeeded();

  await page.getByLabel('Your name').fill('Test Visitor');
  await page.getByLabel('Email address').fill('visitor@example.test');
  await page.getByLabel('Cell number').fill('+27000000000');
  await page.getByLabel(/By submitting this enquiry/).check();
  await page.getByRole('button', { name: 'Send enquiry' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'Select at least one service.',
  );

  results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations).toEqual([]);
});

test('keyboard navigation reaches skip link and restores focus after Escape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('link', { name: 'Skip to main content' }),
  ).toBeFocused();
  await expect(
    page.getByRole('link', { name: 'Skip to main content' }),
  ).toHaveCSS('outline-style', 'solid');
  await expect(
    page.getByRole('link', { name: 'Skip to main content' }),
  ).toHaveCSS('outline-width', '3px');
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('link', { name: 'Agrijuune home' }),
  ).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Menu' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('button', { name: 'Close menu' }),
  ).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');

  await expect(page.getByRole('button', { name: 'Menu' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Menu' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );

  await page.keyboard.press('Enter');
  const servicesLink = page
    .getByRole('navigation', { name: 'Primary' })
    .getByRole('link', { name: 'Services' });
  await servicesLink.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/services$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Menu' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
});

test('reduced-motion preference preserves keyboard-operated controls', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');

  const startDemo = page.getByRole('button', { name: 'Start demo' });
  await startDemo.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Step 1 of 6')).toBeVisible();
});

test('dashboard preview wraps keyboard focus and restores it on close', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start demo' }).focus();
  await page.keyboard.press('Enter');

  const dialog = page.getByRole('dialog', {
    name: 'Your Farm Operations Dashboard',
  });
  const closeButtons = dialog.getByRole('button', {
    name: 'Close dashboard preview',
  });
  await expect(closeButtons.first()).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(closeButtons.last()).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(closeButtons.first()).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('tab', { name: 'Overview' })).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Customer dashboard preview' }),
  ).toBeFocused();
});

test('keeps keyboard focus in the guided demo when finishing and restarting', async ({
  page,
}) => {
  await page.goto('/#platform-demo');
  const start = page.getByRole('button', { name: 'Start demo', exact: true });
  await expect(start).not.toBeFocused();
  await start.press('Enter');

  const dashboard = page.getByRole('dialog', {
    name: 'Your Farm Operations Dashboard',
  });
  await expect(dashboard).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dashboard).toBeHidden();

  const next = page.getByRole('button', { name: 'Next', exact: true });
  for (let step = 1; step < 6; step++) {
    await next.press('Enter');
  }
  await page.getByRole('button', { name: 'Finish demo' }).press('Enter');
  await expect(
    page.getByRole('heading', {
      name: 'You have reached the end of the demo.',
    }),
  ).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('button', { name: 'Restart demo' }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(start).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dashboard).toBeVisible();
});

test('the photo gallery can pause in place and resume by keyboard', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const gallery = page.locator('.home-gallery');
  const track = gallery.locator('.home-gallery__conveyor-track');
  const pause = gallery.getByRole('button', { name: 'Pause photo gallery' });

  await expect(track).toHaveCSS('animation-name', 'home-gallery-conveyor-left');
  await expect(track).toHaveCSS('animation-play-state', 'running');
  await pause.focus();
  await page.keyboard.press('Enter');

  const resume = gallery.getByRole('button', { name: 'Resume photo gallery' });
  await expect(resume).toBeFocused();
  await expect(track).toHaveCSS('animation-play-state', 'paused');
  const transforms = await track.evaluate(async (element) => {
    const before = getComputedStyle(element).transform;
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    return [before, getComputedStyle(element).transform];
  });
  expect(transforms[1]).toBe(transforms[0]);

  await page.keyboard.press('Space');
  await expect(pause).toBeFocused();
  await expect(track).toHaveCSS('animation-play-state', 'running');
});

test('reduced motion shows all three gallery photos without animation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const gallery = page.locator('.home-gallery');
  const track = gallery.locator('.home-gallery__conveyor-track');

  await expect(track).toHaveCSS('animation-name', 'none');
  await expect(gallery.getByRole('button')).toHaveCount(0);
  await expect(track.locator('figure:visible')).toHaveCount(3);
  await expect(track.getByRole('img')).toHaveCount(3);
});

for (const width of [390, 1280]) {
  for (const language of ['en', 'af']) {
    test(`changing the motion preference preserves gallery keyboard position (${language}, ${width}px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.addInitScript((language) => {
        sessionStorage.setItem('agrijuune:language', language);
      }, language);
      await page.goto('/');
      const gallery = page.locator('.home-gallery');
      const heading = gallery.getByRole('heading', { level: 2 });
      const track = gallery.locator('.home-gallery__conveyor-track');
      const pause = gallery.getByRole('button', {
        name:
          language === 'en' ? 'Pause photo gallery' : 'Onderbreek fotogalery',
      });
      await pause.focus();
      await page.keyboard.press('Enter');
      const resume = gallery.getByRole('button', {
        name: language === 'en' ? 'Resume photo gallery' : 'Hervat fotogalery',
      });
      await expect(resume).toBeFocused();
      await expect(track).toHaveCSS('animation-play-state', 'paused');

      await page.emulateMedia({ reducedMotion: 'reduce' });
      await expect(track).toHaveCSS('animation-name', 'none');
      await expect(resume).toHaveCount(0);
      await expect(heading).toBeFocused();
      await expect(track.getByRole('img')).toHaveCount(3);
      await page.keyboard.press('Tab');
      const start = page.getByRole('button', {
        name: language === 'en' ? 'Start demo' : 'Begin demonstrasie',
        exact: true,
      });
      await expect(start).toBeFocused();

      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await expect(resume).toBeVisible();
      await expect(track).toHaveCSS('animation-play-state', 'paused');
      await expect(start).toBeFocused();
      await resume.focus();
      await page.keyboard.press('Space');
      await expect(pause).toBeFocused();
      await expect(track).toHaveCSS('animation-play-state', 'running');
    });
  }
}

test('dashboard tabs support arrows, wrapping, Home, End and focusable content', async ({
  page,
}) => {
  await page.goto('/#platform-demo');
  await page
    .getByRole('button', { name: 'Start demo', exact: true })
    .press('Enter');

  const dialog = page.getByRole('dialog');
  const tabs = dialog.getByRole('tab');
  const overview = dialog.getByRole('tab', { name: 'Overview', exact: true });
  const fleet = tabs.nth(1);
  const schedule = dialog.getByRole('tab', { name: 'Schedule', exact: true });

  await page.keyboard.press('Tab');
  await expect(overview).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(fleet).toBeFocused();
  await expect(fleet).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(schedule).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(overview).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(schedule).toBeFocused();
  await page.keyboard.press('Home');
  await expect(overview).toBeFocused();
  await expect(dialog.getByRole('tabpanel')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(
    dialog.getByRole('tabpanel', { name: 'Overview' }),
  ).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(overview).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('keeps focus on the first demo step when Back becomes disabled', async ({
  page,
}) => {
  await page.goto('/#platform-demo');
  await page
    .getByRole('button', { name: 'Start demo', exact: true })
    .press('Enter');
  const dashboard = page.getByRole('dialog');
  await expect(dashboard).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dashboard).toBeHidden();

  const next = page.getByRole('button', { name: 'Next', exact: true });
  const back = page.getByRole('button', { name: 'Back', exact: true });
  await next.press('Enter');
  await next.press('Enter');
  await back.press('Enter');
  await expect(back).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(back).toBeDisabled();
  await expect(
    page.getByRole('heading', { name: 'Machinery register', exact: true }),
  ).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(next).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Step 2 of 6', { exact: true })).toBeVisible();
});

for (const { language, startLabel, linkLabel, width } of [
  {
    language: 'en',
    startLabel: 'Start demo',
    linkLabel: 'View service info',
    width: 1280,
  },
  {
    language: 'af',
    startLabel: 'Begin demonstrasie',
    linkLabel: 'Bekyk diensinligting',
    width: 390,
  },
]) {
  test(`dashboard service information leads to the project section (${language})`, async ({
    page,
  }) => {
    await page.goto('/#platform-demo');
    await page
      .getByRole('combobox', { name: 'Language' })
      .selectOption(language);
    await page.setViewportSize({ width, height: 844 });
    await page.getByRole('button', { name: startLabel }).press('Enter');

    const dashboard = page.getByRole('dialog');
    await expect(dashboard).toBeVisible();
    await dashboard.getByRole('link', { name: linkLabel }).press('Enter');

    await expect(dashboard).toBeHidden();
    await expect(page).toHaveURL(/\/#interest$/);
    await expect(page.locator('#interest')).toBeFocused();
    await expect(page.locator('#home-interest-title')).toBeInViewport();
    await page.goBack();
    await expect(page).toHaveURL(/\/#platform-demo$/);
    await expect(page.getByRole('progressbar')).toHaveAttribute('value', '1');
  });
}

for (const width of [390, 1280]) {
  for (const language of ['en', 'af']) {
    test(`dashboard preview isolates background scrolling (${language}, ${width}px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.addInitScript((locale) => {
        sessionStorage.setItem('agrijuune:language', locale);
      }, language);
      await page.goto('/#platform-demo');
      const start = page.locator('.guided-demo__intro button');
      await start.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      const root = page.locator('html');
      const backgroundScroll = await page.evaluate(() => window.scrollY);
      await page.mouse.move(2, 2);
      await page.mouse.wheel(0, 700);
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          }),
      );
      expect(await page.evaluate(() => window.scrollY)).toBe(backgroundScroll);
      await expect(root).toHaveCSS('overflow-y', 'hidden');
      await expect(dialog).toHaveCSS('overscroll-behavior-y', 'contain');

      if (width === 390) {
        await dialog.hover();
        await page.mouse.wheel(0, 400);
        await expect
          .poll(() => dialog.evaluate((element) => element.scrollTop))
          .toBeGreaterThan(0);
        expect(await page.evaluate(() => window.scrollY)).toBe(
          backgroundScroll,
        );
      }

      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(root).not.toHaveCSS('overflow-y', 'hidden');
      await expect(
        page.locator('.guided-demo__controls button').last(),
      ).toBeFocused();
    });
  }
}

for (const width of [390, 1280]) {
  for (const language of ['en', 'af']) {
    test(`dashboard preview excludes background controls (${language}, ${width}px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.addInitScript((locale) => {
        sessionStorage.setItem('agrijuune:language', locale);
      }, language);
      await page.goto('/#platform-demo');
      await page.locator('.guided-demo__intro button').click();
      const dialog = page.getByRole('dialog');
      const close = dialog.locator('.dashboard-preview__close');
      const preview = page.locator('.guided-demo__controls button').last();
      await expect(close).toBeFocused();

      // A modal must exclude the background from both focus and accessibility.
      await preview.evaluate((element) => (element as HTMLElement).focus());
      await expect(close).toBeFocused();
      await expect(page.locator('#root')).toHaveAttribute('inert', '');
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(page.locator('#root')).not.toHaveAttribute('inert');
      await expect(preview).toBeFocused();

      await preview.press('Enter');
      await expect(close).toBeFocused();
      await dialog.locator('a[href="#interest"]').press('Enter');
      await expect(dialog).toBeHidden();
      await expect(page.locator('#root')).not.toHaveAttribute('inert');
      await expect(page.locator('#interest')).toBeFocused();
    });
  }
}
