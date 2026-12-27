// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { getRouteCopy, translations } from '../content/translations';
import type { TeamAuthService } from '../auth/team-auth';

const publicPages = [
  {
    path: '/',
    heading: 'Practical farm support, in one place.',
    documentTitle: 'Agrijuune',
  },
  {
    path: '/services',
    heading: 'Two complementary divisions, one practical approach.',
    documentTitle: 'Services | Agrijuune',
  },
  {
    path: '/about',
    heading: 'About Agrijuune',
    documentTitle: 'About & Contact | Agrijuune',
  },
  {
    path: '/contact',
    heading: 'About Agrijuune',
    documentTitle: 'About & Contact | Agrijuune',
  },
  {
    path: '/faq',
    heading: 'Frequently asked questions',
    documentTitle: 'Frequently asked questions | Agrijuune',
  },
  {
    path: '/privacy',
    heading: 'Privacy and demo data',
    documentTitle: 'Privacy and demo data | Agrijuune',
  },
];

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  document.head
    .querySelectorAll(
      'meta[name="description"], meta[name="robots"], meta[property^="og:"], meta[name^="twitter:"], link[rel="canonical"]',
    )
    .forEach((element) => element.remove());
});

describe('dashboard focus during background session updates', () => {
  it.each(['en', 'af'] as const)(
    'preserves the selected tab and keyboard focus in %s',
    async (language) => {
      const copy = translations[language];
      window.sessionStorage.setItem('agrijuune:language', language);
      let finishStartup!: (
        result: Awaited<ReturnType<TeamAuthService['getSession']>>,
      ) => void;
      let emit!: Parameters<TeamAuthService['onAuthStateChange']>[0];
      const service: TeamAuthService = {
        getSession: () =>
          new Promise((resolve) => {
            finishStartup = resolve;
          }),
        onAuthStateChange: (listener) => {
          emit = listener;
          return () => {};
        },
        getRole: async () => ({ ok: true, value: 'team' }),
        signIn: async () => ({ ok: false }),
        signOut: async () => ({ ok: true, value: null }),
        requestPasswordReset: async () => ({ ok: false }),
        updatePassword: async () => ({ ok: false }),
        listMembers: async () => ({ ok: true, value: [] }),
        addTeamMember: async () => ({ ok: false }),
        removeTeamMember: async () => ({ ok: false }),
      };
      render(<App teamAuthService={service} />);
      fireEvent.click(
        screen.getByRole('button', { name: copy.home.demo.startButton }),
      );
      const dialog = screen.getByRole('dialog');
      const fleet = within(dialog).getByRole('tab', {
        name: copy.home.demo.dashboard.tabs.fleet,
      });
      fleet.focus();
      fireEvent.click(fleet);
      expect(fleet).toHaveFocus();
      expect(fleet).toHaveAttribute('aria-selected', 'true');

      // The public page is usable while the initial team session is loading.
      await act(async () => finishStartup({ ok: true, value: null }));
      expect(fleet).toHaveFocus();
      expect(fleet).toHaveAttribute('aria-selected', 'true');

      // A later auth event updates the header, not the visitor's dialog focus.
      const panel = within(dialog).getByRole('tabpanel', {
        name: copy.home.demo.dashboard.tabs.fleet,
      });
      panel.focus();
      await act(async () => emit({ email: 'fixture@example.test' }));
      expect(panel).toHaveFocus();
      expect(fleet).toHaveAttribute('aria-selected', 'true');
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: copy.home.demo.dashboard.eyebrow }),
      ).toHaveFocus();
    },
  );
});

describe('header focus during background session updates', () => {
  it.each([
    ['en', false],
    ['af', false],
    ['en', true],
    ['af', true],
  ] as const)(
    'preserves keyboard focus on the equivalent team control (%s, menu open=%s)',
    async (language, openMenu) => {
      const copy = translations[language];
      window.history.replaceState(null, '', '/faq');
      window.sessionStorage.setItem('agrijuune:language', language);
      let emit!: Parameters<TeamAuthService['onAuthStateChange']>[0];
      const service: TeamAuthService = {
        getSession: async () => ({ ok: true, value: null }),
        onAuthStateChange: (listener) => {
          emit = listener;
          return () => {};
        },
        getRole: async () => ({ ok: true, value: 'team' }),
        signIn: async () => ({ ok: false }),
        signOut: async () => ({ ok: true, value: null }),
        requestPasswordReset: async () => ({ ok: false }),
        updatePassword: async () => ({ ok: false }),
        listMembers: async () => ({ ok: true, value: [] }),
        addTeamMember: async () => ({ ok: false }),
        removeTeamMember: async () => ({ ok: false }),
      };

      render(<App teamAuthService={service} />);
      await act(async () => {});
      const navigation = screen.getByRole('navigation', {
        name: copy.shared.primaryNavigationLabel,
      });
      if (openMenu) {
        fireEvent.click(screen.getByRole('button', { name: copy.shared.menu }));
      }
      const signIn = within(navigation).getByRole('link', {
        name: copy.shared.teamSignIn,
      });
      signIn.focus();
      await act(async () => emit({ email: 'fixture@example.test' }));
      const portal = within(navigation).getByRole('link', {
        name: copy.shared.teamPortal,
      });
      expect(portal).toHaveFocus();
      expect(window.location.pathname).toBe('/faq');

      await act(async () => emit(null));
      expect(
        within(navigation).getByRole('link', {
          name: copy.shared.teamSignIn,
        }),
      ).toHaveFocus();

      await act(async () => emit({ email: 'fixture@example.test' }));
      within(navigation)
        .getByRole('button', {
          name: copy.shared.signOut,
        })
        .focus();
      await act(async () => emit(null));
      expect(
        within(navigation).getByRole('link', {
          name: copy.shared.teamSignIn,
        }),
      ).toHaveFocus();
      expect(window.location.pathname).toBe('/faq');
      if (openMenu) {
        expect(
          screen.getByRole('button', { name: copy.shared.closeMenu }),
        ).toHaveAttribute('aria-expanded', 'true');
      }
    },
  );
});

describe('late sign-in navigation', () => {
  it.each([
    ['en', true],
    ['af', true],
    ['en', false],
    ['af', false],
  ] as const)(
    'respects the current page after sign-in completes (%s, left=%s)',
    async (language, leftSignIn) => {
      const copy = translations[language];
      window.history.replaceState(null, '', '/team/sign-in');
      window.sessionStorage.setItem('agrijuune:language', language);
      type Result = Awaited<ReturnType<TeamAuthService['signIn']>>;
      let finish!: (result: Result) => void;
      const pending = new Promise<Result>((resolve) => {
        finish = resolve;
      });
      const service: TeamAuthService = {
        getSession: async () => ({ ok: true, value: null }),
        onAuthStateChange: () => () => {},
        getRole: async () => ({ ok: true, value: 'team' }),
        signIn: vi.fn(() => pending),
        signOut: vi.fn(async () => ({ ok: true, value: null })),
        requestPasswordReset: async () => ({ ok: false }),
        updatePassword: async () => ({ ok: false }),
        listMembers: async () => ({ ok: true, value: [] }),
        addTeamMember: async () => ({ ok: false }),
        removeTeamMember: async () => ({ ok: false }),
      };

      render(<App teamAuthService={service} />);
      const button = screen.getByRole('button', {
        name: copy.team.signInButton,
      });
      await waitFor(() => expect(button).toBeEnabled());
      fireEvent.change(screen.getByLabelText(copy.team.emailLabel), {
        target: { value: 'member@example.test' },
      });
      fireEvent.change(screen.getByLabelText(copy.team.passwordLabel), {
        target: { value: 'fixture-password' },
      });
      fireEvent.click(button);
      expect(service.signIn).toHaveBeenCalledTimes(1);

      if (leftSignIn) {
        fireEvent.click(
          within(
            screen.getByRole('navigation', {
              name: copy.shared.primaryNavigationLabel,
            }),
          ).getByRole('link', { name: getRouteCopy(language, '/faq').label }),
        );
        expect(window.location.pathname).toBe('/faq');
      }

      await act(async () =>
        finish({
          ok: true,
          value: { email: 'member@example.test' },
        }),
      );

      expect(window.location.pathname).toBe(leftSignIn ? '/faq' : '/team');
      expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
      expect(
        screen.getByRole('link', { name: copy.shared.teamPortal }),
      ).toBeVisible();
      expect(service.signOut).not.toHaveBeenCalled();
    },
  );
});

describe('public navigation sign-out', () => {
  it.each(['en', 'af'] as const)(
    'shows a recoverable sign-out failure and prevents repeated requests (%s)',
    async (language) => {
      const copy = translations[language];
      window.history.replaceState(null, '', '/faq');
      window.sessionStorage.setItem('agrijuune:language', language);
      type Result = Awaited<ReturnType<TeamAuthService['signOut']>>;
      let resolve!: (value: Result) => void;
      const pending = new Promise<Result>((done) => {
        resolve = done;
      });
      const signOut = vi
        .fn<TeamAuthService['signOut']>()
        .mockReturnValueOnce(pending)
        .mockResolvedValueOnce({ ok: false })
        .mockResolvedValueOnce({ ok: true, value: null });
      const service: TeamAuthService = {
        getSession: async () => ({
          ok: true,
          value: { email: 'member@example.test' },
        }),
        onAuthStateChange: () => () => {},
        getRole: async () => ({ ok: true, value: 'team' }),
        signIn: async () => ({ ok: false }),
        requestPasswordReset: async () => ({ ok: false }),
        updatePassword: async () => ({ ok: false }),
        signOut,
        listMembers: async () => ({ ok: true, value: [] }),
        addTeamMember: async () => ({ ok: false }),
        removeTeamMember: async () => ({ ok: false }),
      };

      render(<App teamAuthService={service} />);
      fireEvent.click(screen.getByRole('button', { name: copy.shared.menu }));
      const button = await screen.findByRole('button', {
        name: copy.shared.signOut,
      });
      fireEvent.click(button);
      fireEvent.click(button);
      expect(signOut).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('status')).toHaveTextContent(
        copy.team.signingOut,
      );
      await act(async () => resolve({ ok: false }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(copy.team.signOutError);
      const retry = screen.getByRole('button', {
        name: copy.team.signOutButton,
      });
      expect(retry).toHaveFocus();
      expect(window.location.pathname).toBe('/faq');

      fireEvent.click(retry);
      await waitFor(() => {
        expect(signOut).toHaveBeenCalledTimes(2);
        expect(screen.getByRole('alert')).toHaveTextContent(
          copy.team.signOutError,
        );
      });
      fireEvent.click(
        screen.getByRole('button', { name: copy.team.signOutButton }),
      );
      await waitFor(() => {
        expect(signOut).toHaveBeenCalledTimes(3);
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      });
      expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
      expect(window.location.pathname).toBe('/faq');
    },
  );
});

describe('late header sign-out focus', () => {
  it.each([
    ['en', true],
    ['en', false],
    ['af', true],
    ['af', false],
  ] as const)(
    'keeps focus in the fictional dashboard after sign-out settles (%s, success=%s)',
    async (language, success) => {
      const copy = translations[language];
      window.sessionStorage.setItem('agrijuune:language', language);
      type Result = Awaited<ReturnType<TeamAuthService['signOut']>>;
      let resolve!: (value: Result) => void;
      const pending = new Promise<Result>((done) => {
        resolve = done;
      });
      const service: TeamAuthService = {
        getSession: async () => ({
          ok: true,
          value: { email: 'fixture@example.test' },
        }),
        onAuthStateChange: () => () => {},
        getRole: async () => ({ ok: true, value: 'team' }),
        signIn: async () => ({ ok: false }),
        requestPasswordReset: async () => ({ ok: false }),
        updatePassword: async () => ({ ok: false }),
        signOut: vi.fn(() => pending),
        listMembers: async () => ({ ok: true, value: [] }),
        addTeamMember: async () => ({ ok: false }),
        removeTeamMember: async () => ({ ok: false }),
      };

      render(<App teamAuthService={service} />);
      fireEvent.click(screen.getByRole('button', { name: copy.shared.menu }));
      fireEvent.click(
        await screen.findByRole('button', { name: copy.shared.signOut }),
      );
      expect(service.signOut).toHaveBeenCalledTimes(1);

      fireEvent.click(
        screen.getByRole('button', { name: copy.home.demo.startButton }),
      );
      const dialog = screen.getByRole('dialog');
      const fleet = within(dialog).getByRole('tab', {
        name: copy.home.demo.dashboard.tabs.fleet,
      });
      fleet.focus();
      fireEvent.click(fleet);
      expect(fleet).toHaveFocus();

      await act(async () =>
        resolve(success ? { ok: true, value: null } : { ok: false }),
      );
      expect(fleet).toHaveFocus();
      expect(fleet).toHaveAttribute('aria-selected', 'true');
      if (!success) {
        expect(screen.getByRole('alert')).toHaveTextContent(
          copy.team.signOutError,
        );
      }
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: copy.home.demo.dashboard.eyebrow }),
      ).toHaveFocus();
    },
  );
});

describe('shared sign-out request', () => {
  it.each([
    ['en', 'header'],
    ['en', 'workspace'],
    ['af', 'header'],
    ['af', 'workspace'],
  ] as const)(
    'shares the pending action between header and workspace (%s, %s)',
    async (language, origin) => {
      const copy = translations[language];
      window.history.replaceState(null, '', '/team');
      window.sessionStorage.setItem('agrijuune:language', language);
      type Result = Awaited<ReturnType<TeamAuthService['signOut']>>;
      let resolve!: (value: Result) => void;
      const pending = new Promise<Result>((done) => {
        resolve = done;
      });
      const signOut = vi
        .fn<TeamAuthService['signOut']>()
        .mockReturnValueOnce(pending)
        .mockResolvedValue({ ok: true, value: null });
      const service: TeamAuthService = {
        getSession: async () => ({
          ok: true,
          value: { email: 'member@example.test' },
        }),
        onAuthStateChange: () => () => {},
        getRole: async () => ({ ok: true, value: 'team' }),
        signIn: async () => ({ ok: false }),
        requestPasswordReset: async () => ({ ok: false }),
        updatePassword: async () => ({ ok: false }),
        signOut,
        listMembers: async () => ({ ok: true, value: [] }),
        addTeamMember: async () => ({ ok: false }),
        removeTeamMember: async () => ({ ok: false }),
      };

      render(<App teamAuthService={service} />);
      fireEvent.click(screen.getByRole('button', { name: copy.shared.menu }));
      const nav = within(
        screen.getByRole('navigation', {
          name: copy.shared.primaryNavigationLabel,
        }),
      );
      const main = within(screen.getByRole('main'));
      const header = await nav.findByRole('button', {
        name: copy.shared.signOut,
      });
      const workspace = main.getByRole('button', {
        name: copy.team.signOutButton,
      });

      fireEvent.click(origin === 'header' ? header : workspace);
      fireEvent.click(origin === 'header' ? workspace : header);
      expect(signOut).toHaveBeenCalledTimes(1);
      expect(header).toBeDisabled();
      expect(workspace).toBeDisabled();
      expect(header).toHaveTextContent(copy.team.signingOut);
      expect(workspace).toHaveTextContent(copy.team.signingOut);

      await act(async () => resolve({ ok: false }));
      expect(await main.findByText(copy.team.signOutError)).toBeVisible();
      const retry = main.getByRole('button', { name: copy.team.signOutButton });
      expect(retry).toBeEnabled();
      fireEvent.click(retry);
      expect(
        await main.findByRole('button', { name: copy.team.signInButton }),
      ).toBeVisible();
      expect(signOut).toHaveBeenCalledTimes(2);
      expect(window.location.pathname).toBe('/team');
    },
  );
});

describe('public application shell', () => {
  it('keeps the chosen language when the page reloads in the same tab', () => {
    window.history.replaceState(null, '', '/faq');
    const { unmount } = render(<App />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Language' }), {
      target: { value: 'af' },
    });
    unmount();

    const reloaded = render(<App />);
    expect(screen.getByRole('combobox')).toHaveValue('af');
    expect(document.documentElement.lang).toBe('af-ZA');
    expect(window.location.pathname).toBe('/faq');

    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: 'en' },
    });
    reloaded.unmount();

    render(<App />);
    expect(screen.getByRole('combobox', { name: 'Language' })).toHaveValue(
      'en',
    );
    expect(document.documentElement.lang).toBe('en-ZA');
  });

  it('defaults to English when the stored language is not supported', () => {
    window.sessionStorage.setItem('agrijuune:language', 'de');
    render(<App />);

    expect(screen.getByRole('combobox', { name: 'Language' })).toHaveValue(
      'en',
    );
  });

  it('lets visitors switch languages even when browser storage is unavailable', () => {
    const read = vi
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw new Error('Storage unavailable');
      });
    const write = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('Storage unavailable');
      });
    try {
      render(<App />);
      fireEvent.change(screen.getByRole('combobox', { name: 'Language' }), {
        target: { value: 'af' },
      });

      expect(screen.getByRole('combobox')).toHaveValue('af');
      expect(document.documentElement.lang).toBe('af-ZA');
    } finally {
      read.mockRestore();
      write.mockRestore();
    }
  });

  it('keeps the public homepage and adds team sign-in to the menu', () => {
    render(<App />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Practical farm support, in one place.',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute(
      'href',
      '/privacy',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    expect(screen.getByRole('link', { name: 'Team sign in' })).toHaveAttribute(
      'href',
      '/team/sign-in',
    );
  });

  it('renders the team sign-in page at its direct route', () => {
    window.history.replaceState(null, '', '/team/sign-in');
    render(<App />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Team sign in' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Email address')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });

  it.each(['invite', 'recovery'])(
    'routes Supabase %s callbacks to password setup',
    (type) => {
      window.history.replaceState(
        null,
        '',
        `/#access_token=test-token&type=${type}`,
      );
      render(<App />);

      expect(
        screen.getByRole('heading', {
          level: 1,
          name: 'Set your team password',
        }),
      ).toBeInTheDocument();
    },
  );

  it('routes expired Supabase auth links to password recovery', () => {
    window.history.replaceState(null, '', '/?error=access_denied');
    render(<App />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Set your team password',
      }),
    ).toBeInTheDocument();
  });

  it('explains the demo-only data rules and provides the privacy contact', () => {
    window.history.replaceState(null, '', '/privacy');
    render(<App />);

    expect(
      screen.getByText(/not currently accepting public enquiries/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/do not enter real names/i)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'jezvestptyltd@gmail.com' }),
    ).toHaveAttribute('href', 'mailto:jezvestptyltd@gmail.com');
    expect(screen.getByText(/not legal advice/i)).toBeInTheDocument();
  });

  it('offers sign-in when a signed-out visitor opens the team portal', () => {
    window.history.replaceState(null, '', '/team');
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(window.location.pathname).toBe('/team/sign-in');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Team sign in' }),
    ).toBeInTheDocument();
  });

  it.each(publicPages)(
    'renders the $path route',
    ({ path, heading, documentTitle }) => {
      window.history.replaceState(null, '', path);

      render(<App />);

      expect(
        screen.getByRole('heading', { level: 1, name: heading }),
      ).toBeInTheDocument();
      expect(document.title).toBe(documentTitle);
    },
  );

  it('displays the photo gallery and shows the South Africa map', () => {
    render(<App />);

    const carousel = screen.getByRole('region', {
      name: 'A closer look at farm life.',
    });
    const images = within(carousel).getAllByRole('img');
    expect(images).toHaveLength(3);

    expect(images[0]).toHaveAttribute('src', '/images/field-machinery.webp');
    expect(images[0]).toHaveAttribute(
      'alt',
      'Agricultural machinery working across rows of crops.',
    );
    expect(images[1]).toHaveAttribute('src', '/images/tractor.webp');
    expect(images[1]).toHaveAttribute(
      'alt',
      'A green tractor in a grassy field.',
    );
    expect(images[2]).toHaveAttribute('src', '/images/crop-work.webp');
    expect(images[2]).toHaveAttribute(
      'alt',
      'Farm machinery working in a cultivated crop field.',
    );

    expect(
      within(carousel).queryByRole('button', { name: 'Next' }),
    ).not.toBeInTheDocument();
    expect(
      within(carousel).queryByRole('button', { name: 'Previous' }),
    ).not.toBeInTheDocument();
    expect(
      within(carousel).getByRole('button', { name: 'Pause photo gallery' }),
    ).toHaveAttribute('aria-controls', 'home-gallery-track');

    expect(
      screen.getByRole('img', {
        name: 'Illustrative map of South Africa with Gauteng marked as the initial customer focus.',
      }),
    ).toHaveAttribute('src', '/images/south-africa-map.webp');
  });

  it('pauses and resumes the gallery without resetting it when the language changes', () => {
    const { container } = render(<App />);
    const track = container.querySelector('.home-gallery__conveyor-track');
    const pause = screen.getByRole('button', { name: 'Pause photo gallery' });

    expect(track).toHaveAttribute('data-paused', 'false');
    fireEvent.click(pause);
    expect(track).toHaveAttribute('data-paused', 'true');
    expect(screen.getByRole('button', { name: 'Resume photo gallery' })).toBe(
      pause,
    );

    fireEvent.change(screen.getByRole('combobox', { name: 'Language' }), {
      target: { value: 'af' },
    });
    const resume = screen.getByRole('button', { name: 'Hervat fotogalery' });
    expect(resume).toBe(pause);
    expect(track).toHaveAttribute('data-paused', 'true');

    fireEvent.click(resume);
    expect(track).toHaveAttribute('data-paused', 'false');
    expect(screen.getByRole('button', { name: 'Onderbreek fotogalery' })).toBe(
      pause,
    );
  });

  it('presents both divisions with honest service and availability labels', () => {
    render(<App />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Practical farm support, in one place.',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        level: 3,
        name: 'Farm Management Technology',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        level: 3,
        name: 'Agricultural Machinery Detailing',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Potential capabilities')).toBeInTheDocument();
    expect(screen.getByText('Planned service')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Explore services' }),
    ).toHaveAttribute('href', '#divisions');
    expect(
      screen.getByRole('link', { name: 'Explore the demo' }),
    ).toHaveAttribute('href', '#platform-demo');
    expect(
      within(
        screen.getByRole('region', {
          name: 'Practical farm support, in one place.',
        }),
      ).getByRole('link', { name: 'Project information' }),
    ).toHaveAttribute('href', '#interest');
    expect(document.querySelector('#platform-demo')).toBeInTheDocument();
    expect(
      screen.getByText('Fictional demonstration data'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Start demo' }),
    ).toBeInTheDocument();
    expect(document.querySelector('#interest')).toBeInTheDocument();
    expect(
      screen.getByText(
        /Do not enter real personal, farm or business information/i,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });

  it('explains service capabilities, boundaries, and the enquiry placeholder', () => {
    window.history.replaceState(null, '', '/services');
    render(<App />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Two complementary divisions, one practical approach.',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Potential capability areas' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/not every feature is built or included/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /not mechanical repair, fault diagnosis or formal technical inspection/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/not represented as food-safe sanitation/i),
    ).toBeInTheDocument();
    const interestLink = within(
      screen.getByRole('navigation', { name: 'Services' }),
    ).getByRole('link', { name: 'Project information' });
    expect(interestLink).toHaveAttribute('href', '#services-enquiry');
    expect(document.querySelector('#services-enquiry')).toBeInTheDocument();
    expect(
      screen.getByText(/No form is available. Do not send real personal/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });

  it.each([
    { path: '/', hash: '#interest' },
    { path: '/services', hash: '#services-enquiry' },
  ])('labels the showcase division links on $path', ({ path, hash }) => {
    window.history.replaceState(null, '', path);
    render(<App />);

    const articles = within(screen.getByRole('main')).getAllByRole('article');
    const divisionCards = articles.filter((article) =>
      article.classList.contains('division-card'),
    );
    expect(divisionCards).toHaveLength(2);

    for (const card of divisionCards) {
      expect(
        within(card).getByRole('link', { name: 'Project information' }),
      ).toHaveAttribute('href', hash);
    }

    fireEvent.change(screen.getByRole('combobox', { name: 'Language' }), {
      target: { value: 'af' },
    });

    for (const card of divisionCards) {
      expect(
        within(card).getByRole('link', { name: 'Projekinligting' }),
      ).toHaveAttribute('href', hash);
    }

    const destination = document.querySelector<HTMLElement>(hash);
    expect(destination).toHaveTextContent(
      'Openbare navrae word nie aanvaar nie.',
    );
    expect(destination?.querySelector('form')).toBeNull();
  });

  it('identifies the About page with no business contact', () => {
    window.history.replaceState(null, '', '/about');
    render(<App />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'About Agrijuune' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: 'Gauteng, South Africa',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/does not accept public business enquiries/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/no public enquiry form is available/i),
    ).toBeInTheDocument();
    expect(
      document.querySelector('a[href^="mailto:"]'),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });

  it('uses native details and summaries for accurate FAQ answers', () => {
    window.history.replaceState(null, '', '/faq');
    render(<App />);

    const firstQuestion = screen.getByText('What is Agrijuune developing?');

    expect(firstQuestion.closest('summary')).toBeInTheDocument();
    expect(document.querySelectorAll('.faq-page details')).toHaveLength(9);
    expect(
      screen.getByText(/not mechanical repair, fault diagnosis/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/There is no public enquiry form/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });

  it('localizes FAQ questions and answers into Afrikaans', () => {
    window.history.replaceState(null, '', '/faq');
    render(<App />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Language' }), {
      target: { value: 'af' },
    });

    expect(document.documentElement).toHaveAttribute('lang', 'af-ZA');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Gereelde vrae' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Wat ontwikkel Agrijuune?').closest('summary'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Agrijuune aanvaar tans nie openbare navrae/i),
    ).toBeInTheDocument();
  });

  it('keeps the same FAQ answers expanded when changing language', () => {
    window.history.replaceState(null, '', '/faq');
    render(<App />);

    const availability = screen
      .getByText('Where are services available?')
      .closest('details')!;
    availability.open = true;
    const languageSelect = screen.getByRole('combobox', { name: 'Language' });
    fireEvent.change(languageSelect, { target: { value: 'af' } });

    expect(
      screen.getByText('Waar is dienste beskikbaar?').closest('details'),
    ).toBe(availability);
    expect(availability).toHaveAttribute('open');
    expect(
      screen.getByText('Wat ontwikkel Agrijuune?').closest('details'),
    ).not.toHaveAttribute('open');

    availability.open = false;
    fireEvent.change(languageSelect, { target: { value: 'en' } });
    expect(
      screen.getByText('Where are services available?').closest('details'),
    ).not.toHaveAttribute('open');
  });

  it.each([
    { fragment: '#platform-demo', link: 'Agrijuune home' },
    { fragment: '#divisions', link: 'Home' },
    { fragment: '#interest', link: 'Home' },
  ])(
    'clears $fragment when $link goes to the homepage',
    ({ fragment, link }) => {
      window.history.replaceState(null, '', `/${fragment}`);
      render(<App />);

      const header = screen.getByRole('banner');
      const home = within(header).getByRole('link', { name: link });
      const heading = screen.getByRole('heading', {
        level: 1,
        name: 'Practical farm support, in one place.',
      });
      const initialLength = window.history.length;

      fireEvent.click(home);

      expect(window.location.pathname).toBe('/');
      expect(window.location.hash).toBe('');
      expect(heading).toHaveFocus();
      expect(window.history.length).toBe(initialLength + 1);

      fireEvent.click(home);
      expect(window.history.length).toBe(initialLength + 1);
    },
  );

  it('provides working Home and About / Contact links on the Services page', () => {
    window.history.replaceState(null, '', '/services');
    render(<App />);

    const servicesPageNavigation = screen.getByRole('navigation', {
      name: 'Services',
    });

    fireEvent.click(
      within(servicesPageNavigation).getByRole('link', {
        name: /^Home$/,
      }),
    );
    expect(window.location.pathname).toBe('/');
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Practical farm support, in one place.',
      }),
    ).toHaveFocus();

    window.history.replaceState(null, '', '/services');
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Services' })).getByRole(
        'link',
        { name: /^About \/ Contact$/ },
      ),
    );

    expect(window.location.pathname).toBe('/about');
    expect(
      screen.getByRole('heading', { level: 1, name: 'About Agrijuune' }),
    ).toHaveFocus();
  });

  it('localizes the Services page and demo-data notice into Afrikaans', () => {
    window.history.replaceState(null, '', '/services');
    render(<App />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Language' }), {
      target: { value: 'af' },
    });

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Twee aanvullende afdelings, een praktiese benadering.',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Moontlike vermoëns' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Geen vorm is beskikbaar nie. Moenie regte persoonlike/i,
      ),
    ).toBeInTheDocument();
  });

  it('localizes homepage content into Afrikaans', () => {
    render(<App />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Language' }), {
      target: { value: 'af' },
    });

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Praktiese ondersteuning vir plaasbedrywighede.',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        level: 3,
        name: 'Plaasbestuurstegnologie',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        level: 3,
        name: 'Skoonmaak en versorging van landboumasjinerie',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Verken die demo' }),
    ).toHaveAttribute('href', '#platform-demo');
    expect(screen.getByText('Fiktiewe demonstrasiedata')).toBeInTheDocument();
  });

  it('updates the route and focuses the new page heading', () => {
    render(<App />);
    const primaryNavigation = screen.getByRole('navigation', {
      name: 'Primary',
    });

    fireEvent.click(
      within(primaryNavigation).getByRole('link', { name: 'Services' }),
    );

    expect(window.location.pathname).toBe('/services');
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Two complementary divisions, one practical approach.',
      }),
    ).toHaveFocus();
    expect(document.title).toBe('Services | Agrijuune');
  });

  it('sets route-specific, crawlable and social metadata', () => {
    window.history.replaceState(null, '', '/services');
    render(<App />);

    expect(document.title).toBe('Services | Agrijuune');
    expect(document.querySelector('meta[name="description"]')).toHaveAttribute(
      'content',
      'Explore potential farm management technology capabilities and planned agricultural machinery detailing for farms in Gauteng.',
    );
    expect(document.querySelector('meta[property="og:title"]')).toHaveAttribute(
      'content',
      'Services | Agrijuune',
    );
    expect(
      document.querySelector('meta[property="og:description"]'),
    ).toHaveAttribute(
      'content',
      'Explore potential farm management technology capabilities and planned agricultural machinery detailing for farms in Gauteng.',
    );
    expect(document.querySelector('meta[property="og:url"]')).toHaveAttribute(
      'content',
      'https://agrijuune.vercel.app/services',
    );
    expect(document.querySelector('meta[name="twitter:card"]')).toHaveAttribute(
      'content',
      'summary_large_image',
    );
    expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://agrijuune.vercel.app/services',
    );
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute(
      'content',
      'index,follow',
    );
  });

  it('canonicalizes the contact alias and excludes unknown routes from indexing', () => {
    window.history.replaceState(null, '', '/contact');
    render(<App />);

    expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://agrijuune.vercel.app/about',
    );

    act(() => {
      window.history.replaceState(null, '', '/not-found');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute(
      'content',
      'noindex,nofollow',
    );
    expect(
      document.querySelector('link[rel="canonical"]'),
    ).not.toBeInTheDocument();
    expect(
      document.querySelector('meta[property="og:url"]'),
    ).not.toBeInTheDocument();
  });

  it('focuses the homepage heading when navigating home', () => {
    window.history.replaceState(null, '', '/services');
    render(<App />);

    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Primary' })).getByRole(
        'link',
        { name: 'Home' },
      ),
    );

    expect(window.location.pathname).toBe('/');
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Practical farm support, in one place.',
      }),
    ).toHaveFocus();
  });

  it('updates the active page after browser history navigation', () => {
    render(<App />);
    const primaryNavigation = screen.getByRole('navigation', {
      name: 'Primary',
    });

    fireEvent.click(
      within(primaryNavigation).getByRole('link', { name: 'FAQ' }),
    );
    act(() => {
      window.history.replaceState(null, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(
      within(primaryNavigation).getByRole('link', { name: 'Home' }),
    ).toHaveAttribute('aria-current', 'page');
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Practical farm support, in one place.',
      }),
    ).toHaveFocus();
  });

  it.each([true, false])(
    'restores focus on Forward from the demo only if the menu held focus (%s)',
    (menuHeldFocus) => {
      window.history.replaceState(null, '', '/#platform-demo');
      render(<App />);
      const navigation = screen.getByRole('navigation', { name: 'Primary' });
      const menu = screen.getByRole('button', { name: 'Menu' });
      const heading = screen.getByRole('heading', { level: 1 });
      const focused = menuHeldFocus
        ? within(navigation).getByRole('link', { name: 'Services' })
        : screen.getByRole('link', { name: 'Skip to main content' });

      fireEvent.click(menu);
      focused.focus();
      expect(focused).toHaveFocus();
      act(() => {
        window.history.replaceState(null, '', '/');
        window.dispatchEvent(new PopStateEvent('popstate'));
      });

      expect(menu).toHaveAttribute('aria-expanded', 'false');
      expect(menuHeldFocus ? heading : focused).toHaveFocus();
    },
  );

  it('switches language while preserving the route and updating page metadata', () => {
    window.history.replaceState(null, '', '/services');
    const metaDescription = document.createElement('meta');
    metaDescription.name = 'description';
    document.head.append(metaDescription);

    render(<App />);
    const languageSelect = screen.getByRole('combobox', { name: 'Language' });
    languageSelect.focus();
    fireEvent.change(languageSelect, { target: { value: 'af' } });

    expect(window.location.pathname).toBe('/services');
    expect(languageSelect).toHaveFocus();
    expect(languageSelect).toHaveValue('af');
    expect(document.documentElement).toHaveAttribute('lang', 'af-ZA');
    expect(document.title).toBe('Dienste | Agrijuune');
    expect(metaDescription).toHaveAttribute(
      'content',
      'Verken moontlike plaasbestuurstegnologievermoëns en beplande skoonmaak en versorging van landboumasjinerie vir plase in Gauteng.',
    );
    expect(
      document.querySelector('meta[property="og:locale"]'),
    ).toHaveAttribute('content', 'af_ZA');
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Twee aanvullende afdelings, een praktiese benadering.',
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      within(
        screen.getByRole('navigation', { name: 'Primêre navigasie' }),
      ).getByRole('link', { name: 'Gereelde vrae' }),
    );

    expect(window.location.pathname).toBe('/faq');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Gereelde vrae' }),
    ).toHaveFocus();
    expect(document.title).toBe('Gereelde vrae | Agrijuune');
    expect(languageSelect).toHaveValue('af');
    expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://agrijuune.vercel.app/faq',
    );
  });

  it('closes the mobile menu on Escape and restores focus to its toggle', () => {
    render(<App />);
    const menuToggle = screen.getByRole('button', { name: 'Menu' });

    fireEvent.click(menuToggle);
    expect(menuToggle).toHaveAttribute('aria-expanded', 'true');

    fireEvent.keyDown(menuToggle, { key: 'Escape' });

    expect(screen.getByRole('button', { name: 'Menu' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.getByRole('button', { name: 'Menu' })).toHaveFocus();
  });

  it('localizes the mobile menu controls when Afrikaans is selected', () => {
    render(<App />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Language' }), {
      target: { value: 'af' },
    });

    const menuToggle = screen.getByRole('button', { name: 'Kieslys' });
    fireEvent.click(menuToggle);

    expect(menuToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Sluit kieslys' })).toBeVisible();
    expect(
      screen.getByRole('navigation', { name: 'Primêre navigasie' }),
    ).toBeInTheDocument();
  });
});
