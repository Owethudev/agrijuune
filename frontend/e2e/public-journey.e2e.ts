import { expect, test, type Page } from '@playwright/test';
import { translations } from '../src/content/translations';

test('keeps the homepage copy within a narrow viewport in both languages', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto('/');
  const home = page.locator('.home-page');
  await expect(home.locator('h1')).toBeVisible();

  async function expectNoHorizontalOverflow() {
    await page.evaluate(() => document.fonts.ready);
    for (const container of [page.locator('html'), home]) {
      const size = await container.evaluate((element) => ({
        width: element.clientWidth,
        scrollWidth: element.scrollWidth,
      }));
      expect(size.scrollWidth).toBeLessThanOrEqual(size.width);
    }
  }

  await expectNoHorizontalOverflow();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('combobox').selectOption('af');
  await page
    .getByRole('button', { name: 'Sluit kieslys', exact: true })
    .click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'af-ZA');
  await expectNoHorizontalOverflow();
});

test('recovers from an unknown route with a localized home link', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/stale-demo-link');
  const main = page.getByRole('main');
  await expect(
    main.getByRole('heading', { name: 'Page not found' }),
  ).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    'content',
    'noindex,nofollow',
  );
  await expect(main.getByRole('link', { name: 'Back to home' })).toBeVisible();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('combobox').selectOption('af');
  const homeLink = main.getByRole('link', { name: 'Terug na tuisblad' });
  await expect(homeLink).toHaveAttribute('href', '/');
  await homeLink.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/$/);
  await expect(main.getByRole('heading', { level: 1 })).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('lang', 'af-ZA');
  await page.goBack();
  await expect(
    main.getByRole('heading', { name: 'Bladsy nie gevind nie' }),
  ).toBeFocused();
  await expect(homeLink).toBeVisible();
});

test('keeps the division enquiry links when the demo fixture enables enquiries', async ({
  page,
}) => {
  for (const { path, hash } of [
    { path: '/', hash: '#interest' },
    { path: '/services', hash: '#services-enquiry' },
  ]) {
    await page.goto(path);
    const links = page
      .locator('.division-card')
      .getByRole('link', { name: /^Express interest in / });
    await expect(links).toHaveCount(2);
    for (const link of await links.all()) {
      await expect(link).toHaveAttribute('href', hash);
      await link.focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(new RegExp(hash + '$'));
      await expect(page.locator(hash).getByLabel('Your name')).toBeVisible();
      await page.goBack();
    }
  }
});

const successResponse = {
  success: true,
  data: {
    enquiryId: '00000000-0000-0000-0000-000000000001',
    notificationStatus: 'not_configured',
  },
};

async function openEnquiryForm(page: Page) {
  await page.goto('/');
  await page
    .getByRole('heading', { name: 'Demo and data limits' })
    .scrollIntoViewIfNeeded();
}

async function fillRequiredFields(page: Page, selectService = true) {
  await page.getByLabel('Your name').fill('Test Visitor');
  await page.getByLabel('Email address').fill('visitor@example.test');
  await page.getByLabel('Cell number').fill('+27000000000');

  if (selectService) {
    await page
      .getByRole('checkbox', { name: 'Farm Management Technology' })
      .check();
  }

  await page.getByLabel(/By submitting this enquiry/).check();
}

test('completes the Home, Services, demo and enquiry journey without a login', async ({
  page,
}) => {
  await page.route('**/api/v1/enquiries', async (route) => {
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify(successResponse),
    });
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const primaryNavigation = page.getByRole('navigation', { name: 'Primary' });
  await primaryNavigation.getByRole('link', { name: 'Services' }).click();
  await expect(page).toHaveURL(/\/services$/);

  await primaryNavigation.getByRole('link', { name: 'Home' }).click();
  await page.getByRole('link', { name: 'Explore the demo' }).click();
  await expect(page).toHaveURL(/#platform-demo$/);
  await page.getByRole('button', { name: 'Start demo' }).click();
  await expect(
    page.getByRole('dialog', { name: 'Your Farm Operations Dashboard' }),
  ).toBeVisible();
  await page.getByRole('tab', { name: 'Schedule' }).click();
  await expect(page.getByText(/500h oil & filter service/i)).toBeVisible();
  await page
    .getByRole('button', { name: 'Close dashboard preview' })
    .first()
    .click();
  await expect(page.getByText('Step 1 of 6')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Customer dashboard preview' }),
  ).toBeFocused();

  await page
    .getByRole('heading', { name: 'Demo and data limits' })
    .scrollIntoViewIfNeeded();
  await fillRequiredFields(page);
  await page.getByRole('button', { name: 'Send enquiry' }).click();

  await expect(page.getByRole('status')).toContainText(
    'Your enquiry has been received.',
  );
});

test('shows local and server validation errors accessibly', async ({
  page,
}) => {
  let requestCount = 0;
  await page.route('**/api/v1/enquiries', async (route) => {
    requestCount += 1;
    await route.fulfill({
      status: 422,
      contentType: 'application/json',
      body: JSON.stringify({
        error: {
          code: 'INVALID_ENQUIRY',
          message: 'Invalid input',
        },
      }),
    });
  });

  await openEnquiryForm(page);
  await fillRequiredFields(page, false);
  await page.getByRole('button', { name: 'Send enquiry' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'Select at least one service.',
  );
  expect(requestCount).toBe(0);

  await page
    .getByRole('checkbox', { name: 'Farm Management Technology' })
    .check();
  await page.getByRole('button', { name: 'Send enquiry' }).click();
  await expect(page.getByRole('alert')).toContainText('Check your details');
  expect(requestCount).toBe(1);
});

test('shows a service-unavailable message and safely retries the same request', async ({
  page,
}) => {
  const idempotencyKeys: string[] = [];
  await page.route('**/api/v1/enquiries', async (route) => {
    idempotencyKeys.push(route.request().headers()['idempotency-key'] ?? '');
    if (idempotencyKeys.length === 1) {
      await route.abort('failed');
      return;
    }

    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify(successResponse),
    });
  });

  await openEnquiryForm(page);
  await fillRequiredFields(page);
  await page.getByRole('button', { name: 'Send enquiry' }).click();
  await expect(page.getByRole('alert')).toContainText(
    'We could not submit your enquiry.',
  );

  await page.getByRole('button', { name: 'Send enquiry' }).click();
  await expect(page.getByRole('status')).toContainText(
    'Your enquiry has been received.',
  );
  expect(idempotencyKeys).toHaveLength(2);
  expect(idempotencyKeys[0]).not.toBe('');
  expect(idempotencyKeys[1]).toBe(idempotencyKeys[0]);
});

for (const language of ['en', 'af'] as const) {
  for (const width of [390, 1280]) {
    for (const surface of ['home', 'services'] as const) {
      test(`retains details until a valid enquiry receipt (${language}, ${width}px, ${surface})`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 844 });
        await page.addInitScript(
          (locale) => sessionStorage.setItem('agrijuune:language', locale),
          language,
        );
        const requests: { key: string; body: string | null }[] = [];
        await page.route('**/api/v1/enquiries', async (route) => {
          requests.push({
            key: route.request().headers()['idempotency-key'] ?? '',
            body: route.request().postData(),
          });
          if (requests.length === 1) {
            await route.fulfill({
              status: 200,
              contentType: 'text/html',
              body: '<html>Gateway response</html>',
            });
            return;
          }
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(successResponse),
          });
        });
        const copy =
          surface === 'home'
            ? translations[language].home.interest.form
            : translations[language].services.enquiry.form;
        await page.goto(
          surface === 'home' ? '/#interest' : '/services#services-enquiry',
        );
        const name = page.getByLabel(copy.contactNameLabel);
        const email = page.getByLabel(copy.emailLabel);
        const service = page.getByRole('checkbox', {
          name: copy.technologyOptionLabel,
        });
        const consent = page.getByRole('checkbox', {
          name: copy.privacyAcknowledgement,
        });
        await name.fill('Synthetic Visitor');
        await email.fill('visitor@example.test');
        await page.getByLabel(copy.cellNumberLabel).fill('+27000000000');
        await service.check();
        await consent.check();
        const submit = page.getByRole('button', { name: copy.submitLabel });
        await submit.click();
        await expect(page.getByRole('alert')).toHaveText(
          copy.unconfirmedMessage,
        );
        await expect(name).toHaveValue('Synthetic Visitor');
        await expect(email).toHaveValue('visitor@example.test');
        await expect(service).toBeChecked();
        await expect(consent).toBeChecked();
        await expect(page.getByText(copy.successMessage)).toHaveCount(0);
        await submit.click();
        await expect(page.getByRole('status')).toHaveText(copy.successMessage);
        await expect(name).toHaveValue('');
        await expect(service).not.toBeChecked();
        await expect(consent).not.toBeChecked();
        expect(requests).toHaveLength(2);
        expect(requests[0].key).not.toBe('');
        expect(requests[1]).toEqual(requests[0]);
      });
    }
  }
}

for (const language of ['en', 'af'] as const) {
  for (const width of [390, 1280]) {
    test(`keeps keyboard focus and prevents repeat enquiries while pending (${language}, ${width}px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.addInitScript(
        (locale) => sessionStorage.setItem('agrijuune:language', locale),
        language,
      );
      let releaseFirst!: () => void;
      let releaseSecond!: () => void;
      const first = new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      const second = new Promise<void>((resolve) => {
        releaseSecond = resolve;
      });
      const requests: { key: string; body: string | null }[] = [];
      await page.route('**/api/v1/enquiries', async (route) => {
        requests.push({
          key: route.request().headers()['idempotency-key'] ?? '',
          body: route.request().postData(),
        });
        if (requests.length === 1) {
          await first;
          await route.fulfill({ status: 503, body: '{}' });
        } else {
          await second;
          await route.fulfill({ status: 200, json: successResponse });
        }
      });
      try {
        const copy = translations[language].home.interest.form;
        await page.goto('/#interest');
        const name = page.getByLabel(copy.contactNameLabel);
        await name.fill('Synthetic Visitor');
        await page.getByLabel(copy.emailLabel).fill('visitor@example.test');
        await page.getByLabel(copy.cellNumberLabel).fill('+27000000000');
        const service = page.getByRole('checkbox', {
          name: copy.technologyOptionLabel,
        });
        const consent = page.getByRole('checkbox', {
          name: copy.privacyAcknowledgement,
        });
        await service.check();
        await consent.check();
        await name.focus();
        await page.keyboard.press('Enter');
        const pending = page.getByRole('button', {
          name: copy.submittingLabel,
        });
        await expect(pending).toHaveAttribute('aria-disabled', 'true');
        await expect.poll(() => requests.length).toBe(1);
        await expect(name).toBeFocused();
        await expect(name).not.toBeEditable();
        await expect(service).toBeDisabled();
        await expect(consent).toBeDisabled();
        await page.keyboard.type(' unwanted edit');
        await expect(name).toHaveValue('Synthetic Visitor');
        await page.keyboard.press('Enter');
        await pending.focus();
        await page.keyboard.press('Enter');
        await page.keyboard.press('Space');
        await expect(pending).toBeFocused();
        expect(requests).toHaveLength(1);

        releaseFirst();
        await expect(page.getByRole('alert')).toHaveText(copy.errorMessage);
        await expect(name).toBeEditable();
        await expect(name).toHaveValue('Synthetic Visitor');
        await expect(service).toBeChecked();
        const submit = page.getByRole('button', { name: copy.submitLabel });
        await expect(submit).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(pending).toBeFocused();
        await expect(pending).toHaveAttribute('aria-disabled', 'true');
        await page.keyboard.press('Enter');
        await expect.poll(() => requests.length).toBe(2);
        releaseSecond();
        await expect(page.getByRole('status')).toHaveText(copy.successMessage);
        await expect(submit).toBeFocused();
        await expect(name).toHaveValue('');
        expect(requests[0].key).not.toBe('');
        expect(requests[1]).toEqual(requests[0]);
      } finally {
        releaseFirst();
        releaseSecond();
      }
    });
  }
}

for (const language of ['en', 'af'] as const) {
  for (const width of [390, 1280]) {
    test(`recovers an unconfirmed enquiry after a stalled response (${language}, ${width}px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.addInitScript(
        (locale) => sessionStorage.setItem('agrijuune:language', locale),
        language,
      );
      await page.clock.install();
      let releaseFirst!: () => void;
      const first = new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      const requests: { key: string; body: string | null }[] = [];
      await page.route('**/api/v1/enquiries', async (route) => {
        requests.push({
          key: route.request().headers()['idempotency-key'] ?? '',
          body: route.request().postData(),
        });
        if (requests.length === 1) {
          await first;
          // The timed-out request may already have been cancelled by Chromium.
          await route.abort().catch(() => undefined);
          return;
        }
        await route.fulfill({ status: 200, json: successResponse });
      });
      try {
        const copy = translations[language].home.interest.form;
        await page.goto('/#interest');
        const name = page.getByLabel(copy.contactNameLabel);
        const email = page.getByLabel(copy.emailLabel);
        const service = page.getByRole('checkbox', {
          name: copy.technologyOptionLabel,
        });
        const consent = page.getByRole('checkbox', {
          name: copy.privacyAcknowledgement,
        });
        await name.fill('Synthetic Visitor');
        await email.fill('visitor@example.test');
        await page.getByLabel(copy.cellNumberLabel).fill('+27000000000');
        await service.check();
        await consent.check();
        const submit = page.getByRole('button', { name: copy.submitLabel });
        await submit.click();
        await expect.poll(() => requests.length).toBe(1);
        await expect(name).not.toBeEditable();
        await page.clock.fastForward(30_000);
        await expect(page.getByRole('alert')).toHaveText(
          copy.unconfirmedMessage,
        );
        await expect(name).toBeEditable();
        await expect(name).toHaveValue('Synthetic Visitor');
        await expect(email).toHaveValue('visitor@example.test');
        await expect(service).toBeChecked();
        await expect(consent).toBeChecked();
        await expect(submit).toBeFocused();
        expect(requests).toHaveLength(1);
        releaseFirst();
        await submit.click();
        await expect(page.getByRole('status')).toHaveText(copy.successMessage);
        await expect(name).toHaveValue('');
        expect(requests).toHaveLength(2);
        expect(requests[0].key).not.toBe('');
        expect(requests[1]).toEqual(requests[0]);
      } finally {
        releaseFirst();
      }
    });
  }
}

for (const width of [390, 1280]) {
  for (const surface of ['home', 'services'] as const) {
    test(`translates the missing-service error without discarding the draft (${width}px, ${surface})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      let requests = 0;
      await page.route('**/api/v1/enquiries', (route) => {
        requests++;
        return route.abort();
      });
      await page.goto(
        surface === 'home' ? '/#interest' : '/services#services-enquiry',
      );
      const en =
        surface === 'home'
          ? translations.en.home.interest.form
          : translations.en.services.enquiry.form;
      const af =
        surface === 'home'
          ? translations.af.home.interest.form
          : translations.af.services.enquiry.form;
      await fillRequiredFields(page, false);
      await page.getByRole('button', { name: en.submitLabel }).click();
      const error = page.locator('#enquiry-services-error');
      await expect(error).toHaveText(en.servicesRequiredMessage);
      const language = page.getByRole('combobox', {
        name: translations.en.shared.languageSwitcherLabel,
      });
      if (width < 960)
        await page.getByRole('button', { name: 'Menu', exact: true }).click();
      await language.selectOption('af');
      await expect(error).toHaveText(af.servicesRequiredMessage);
      await expect(page.getByLabel(af.contactNameLabel)).toHaveValue(
        'Test Visitor',
      );
      await page
        .getByRole('combobox', {
          name: translations.af.shared.languageSwitcherLabel,
        })
        .selectOption('en');
      await expect(error).toHaveText(en.servicesRequiredMessage);
      if (width < 960)
        await page
          .getByRole('button', { name: 'Close menu', exact: true })
          .click();
      await page
        .getByRole('checkbox', { name: en.technologyOptionLabel })
        .check();
      await expect(error).toHaveCount(0);
      expect(requests).toBe(0);
    });
  }
}

test('mobile navigation and the language switch remain usable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  const menuButton = page.getByRole('button', { name: 'Menu' });
  const primaryNavigation = page.getByRole('navigation', { name: 'Primary' });
  await expect(menuButton).toHaveAttribute('aria-expanded', 'false');
  await menuButton.click();
  await expect(menuButton).toHaveAttribute('aria-expanded', 'true');
  await primaryNavigation.getByRole('link', { name: 'Services' }).click();
  await expect(page).toHaveURL(/\/services$/);
  await expect(menuButton).toHaveAttribute('aria-expanded', 'false');

  await menuButton.click();
  await page.getByRole('combobox', { name: 'Language' }).selectOption('af');
  await expect(page.locator('html')).toHaveAttribute('lang', 'af-ZA');
  const afrikaansNavigation = page.getByRole('navigation', {
    name: 'Primêre navigasie',
  });
  await afrikaansNavigation.getByRole('link', { name: 'Tuis' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('the FAQ opens the guided demo in the visitor’s chosen language', async ({
  page,
}) => {
  await page.goto('/faq');
  await page.getByText('Can I view a demonstration?', { exact: true }).click();
  const question = page.locator('details[open]');
  await expect(
    question.getByText(/fictional farm and machinery examples/),
  ).toBeVisible();
  await expect(
    question.getByRole('link', { name: 'Explore the guided demo' }),
  ).toHaveAttribute('href', '/#platform-demo');

  await page.getByRole('combobox', { name: 'Language' }).selectOption('af');
  await expect(
    question.getByText('Kan ek ’n demonstrasie sien?', { exact: true }),
  ).toBeVisible();
  await expect(
    question.getByText(/Geen registrasie of plaasbesonderhede/),
  ).toBeVisible();
  await question
    .getByRole('link', { name: 'Verken die begeleide demonstrasie' })
    .click();
  await expect(page).toHaveURL(/\/#platform-demo$/);
  await expect(page.locator('#platform-demo')).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('lang', 'af-ZA');
  await page.getByRole('button', { name: 'Begin demonstrasie' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/faq$/);
  await expect(
    page.getByRole('heading', { name: 'Gereelde vrae', level: 1 }),
  ).toBeFocused();
});

test('Home clears a demo link without breaking Back and Forward', async ({
  page,
}) => {
  await page.goto('/#platform-demo');
  await page.getByRole('link', { name: 'Agrijuune home' }).press('Enter');

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();

  await page.goBack();
  await expect(page).toHaveURL(/\/#platform-demo$/);
  await expect(page.getByRole('button', { name: 'Start demo' })).toBeVisible();

  await page.goForward();
  await expect(page).toHaveURL(/\/$/);
});

for (const { language, viewport, question, linkName } of [
  {
    language: 'en',
    viewport: { width: 1348, height: 926 },
    question: 'Can I view a demonstration?',
    linkName: 'Explore the guided demo',
  },
  {
    language: 'af',
    viewport: { width: 320, height: 844 },
    question: 'Kan ek ’n demonstrasie sien?',
    linkName: 'Verken die begeleide demonstrasie',
  },
]) {
  test(`the FAQ demo link has a usable pointer target in ${language}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/faq');
    if (language === 'af') {
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      await page.getByRole('combobox').selectOption('af');
      await page.getByRole('button', { name: 'Sluit kieslys' }).click();
    }
    await page.getByText(question, { exact: true }).click();
    const demoLink = page.getByRole('link', { name: linkName });
    await demoLink.scrollIntoViewIfNeeded();
    await expect(demoLink).toBeVisible();
    const target = await demoLink.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return {
        height: rect.height,
        singleBox: element.getClientRects().length === 1,
        centerHit: element.contains(
          document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          ),
        ),
      };
    });
    expect(target.height).toBeGreaterThanOrEqual(44);
    expect(target.singleBox).toBe(true);
    expect(target.centerHit).toBe(true);
    await demoLink.click();
    await expect(page).toHaveURL(/\/#platform-demo$/);
    await expect(page.locator('#platform-demo')).toBeFocused();
    await expect(page.locator('html')).toHaveAttribute(
      'lang',
      `${language}-ZA`,
    );
  });
}
