// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { useRef, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { translations, type Language } from '../content/translations';
import {
  TeamAuthProvider,
  type TeamAuthService,
  type TeamMember,
  type TeamRole,
} from './team-auth';
import { TeamPortalPage, TeamSignInPage } from './TeamPages';
import { useTeamAuth } from './team-auth-context';

function createService(
  role: TeamRole | null,
  session: { email: string | null } | null = null,
  signOutFails = false,
) {
  const signOut = vi.fn<TeamAuthService['signOut']>(async () => {
    if (signOutFails) {
      throw new Error('test sign-out failure');
    }

    return { ok: true, value: null };
  });
  const addTeamMember = vi.fn<TeamAuthService['addTeamMember']>(async () => ({
    ok: true,
    value: null,
  }));
  const listMembers = vi.fn<TeamAuthService['listMembers']>(async () => ({
    ok: true,
    value: [],
  }));
  const requestPasswordReset = vi.fn<TeamAuthService['requestPasswordReset']>(
    async () => ({ ok: true, value: null }),
  );
  const updatePassword = vi.fn<TeamAuthService['updatePassword']>(async () => ({
    ok: true,
    value: null,
  }));

  const service: TeamAuthService = {
    getSession: async () => ({ ok: true, value: session }),
    onAuthStateChange: () => () => {},
    signIn: async () => ({
      ok: true,
      value: { email: 'member@example.test' },
    }),
    requestPasswordReset,
    updatePassword,
    signOut,
    getRole: async () => ({ ok: true, value: role }),
    listMembers,
    addTeamMember,
    removeTeamMember: async () => ({ ok: true, value: null }),
  };

  return {
    service,
    signOut,
    addTeamMember,
    requestPasswordReset,
    updatePassword,
  };
}

function SignInFixture({
  service,
  onAuthenticated,
  language = 'en',
}: {
  service: TeamAuthService;
  onAuthenticated: () => void;
  language?: Language;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  return (
    <TeamAuthProvider service={service}>
      <TeamSignInPage
        copy={translations[language].team}
        headingRef={headingRef}
        onAuthenticated={onAuthenticated}
      />
    </TeamAuthProvider>
  );
}

function PortalFixture({
  service,
  language = 'en',
  onSignIn = () => {},
}: {
  service: TeamAuthService;
  language?: Language;
  onSignIn?: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  return (
    <TeamAuthProvider service={service}>
      <TeamPortalPage
        copy={translations[language].team}
        headingRef={headingRef}
        onSignIn={onSignIn}
      />
    </TeamAuthProvider>
  );
}

beforeEach(() => {
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

describe('shared sign-out operation', () => {
  it.each(['rejected', 'unconfirmed'] as const)(
    'coalesces concurrent callers and unlocks after %s sign-out',
    async (failure) => {
      const { service, signOut } = createService('team', {
        email: 'member@example.test',
      });
      type Result = Awaited<ReturnType<TeamAuthService['signOut']>>;
      let finish!: (value: Result) => void;
      let fail!: (error: Error) => void;
      const pending = new Promise<Result>((resolve, reject) => {
        finish = resolve;
        fail = reject;
      });
      signOut.mockReturnValueOnce(pending);

      const { result } = renderHook(() => useTeamAuth(), {
        wrapper: ({ children }: { children: ReactNode }) => (
          <TeamAuthProvider service={service}>{children}</TeamAuthProvider>
        ),
      });
      await waitFor(() =>
        expect(result.current.state.status).toBe('authenticated'),
      );
      let first!: Promise<boolean>;
      let second!: Promise<boolean>;
      act(() => {
        first = result.current.signOut();
        second = result.current.signOut();
      });
      expect(signOut).toHaveBeenCalledTimes(1);
      expect(result.current.signingOut).toBe(true);

      await act(async () => {
        if (failure === 'rejected') fail(new Error('fixture network failure'));
        else finish({ ok: false });
        expect(await Promise.all([first, second])).toEqual([false, false]);
      });
      expect(result.current.signingOut).toBe(false);
      expect(result.current.state).toEqual({
        status: 'error',
        message: 'sign-out',
      });

      await act(async () => {
        expect(await result.current.signOut()).toBe(true);
      });
      expect(signOut).toHaveBeenCalledTimes(2);
      expect(result.current.state.status).toBe('signed-out');
      expect(result.current.signingOut).toBe(false);
    },
  );
});

describe('team session ordering', () => {
  function sessionFixture() {
    const { service, signOut } = createService('team');
    let emit!: Parameters<TeamAuthService['onAuthStateChange']>[0];
    service.onAuthStateChange = (listener) => {
      emit = listener;
      return () => {};
    };
    function deferred<T>() {
      let resolve!: (value: T) => void;
      let reject!: (error: Error) => void;
      const promise = new Promise<T>((yes, no) => {
        resolve = yes;
        reject = no;
      });
      return { promise, resolve, reject };
    }
    type SessionResult = Awaited<ReturnType<TeamAuthService['getSession']>>;
    type RoleResult = Awaited<ReturnType<TeamAuthService['getRole']>>;
    const startup = deferred<SessionResult>();
    service.getSession = () => startup.promise;
    const oldRole = deferred<RoleResult>();
    const newRole = deferred<RoleResult>();
    service.getRole = vi.fn((email) =>
      email === 'old@example.test' ? oldRole.promise : newRole.promise,
    );
    function mount() {
      return renderHook(() => useTeamAuth(), {
        wrapper: ({ children }: { children: ReactNode }) => (
          <TeamAuthProvider service={service}>{children}</TeamAuthProvider>
        ),
      });
    }
    return {
      service,
      signOut,
      startup,
      oldRole,
      newRole,
      emit: (email: string | null) => emit(email ? { email } : null),
      mount,
    };
  }

  it.each(['admin', null, 'failed', 'rejected'] as const)(
    'ignores an explicit sign-in role result (%s) when a different account has signed in',
    async (role) => {
      const f = sessionFixture();
      f.service.signIn = async () => ({
        ok: true,
        value: { email: 'old@example.test' },
      });
      const { result } = f.mount();
      await act(async () => f.startup.resolve({ ok: true, value: null }));
      let signingIn!: Promise<boolean>;
      await act(async () => {
        signingIn = result.current.signIn(
          'old@example.test',
          'fixture-password',
        );
      });
      expect(f.service.getRole).toHaveBeenCalledWith('old@example.test');
      await act(async () => {
        f.emit('new@example.test');
        f.newRole.resolve({ ok: true, value: 'team' });
      });
      await act(async () => {
        if (role === 'rejected')
          f.oldRole.reject(new Error('fixture role failure'));
        else
          f.oldRole.resolve(
            role === 'failed' ? { ok: false } : { ok: true, value: role },
          );
        expect(await signingIn).toBe(false);
      });
      expect(f.signOut).not.toHaveBeenCalled();
      expect(result.current.state).toEqual({
        status: 'authenticated',
        email: 'new@example.test',
        role: 'team',
      });
    },
  );

  it('does not restore the explicit sign-in role after a newer signed-out event', async () => {
    const f = sessionFixture();
    f.service.signIn = async () => ({
      ok: true,
      value: { email: 'old@example.test' },
    });
    const { result } = f.mount();
    await act(async () => f.startup.resolve({ ok: true, value: null }));
    let signingIn!: Promise<boolean>;
    await act(async () => {
      signingIn = result.current.signIn('old@example.test', 'fixture-password');
    });
    act(() => f.emit(null));
    await act(async () => {
      f.oldRole.resolve({ ok: true, value: 'admin' });
      expect(await signingIn).toBe(false);
    });
    expect(result.current.state).toEqual({ status: 'signed-out' });
  });

  it('accepts the ordinary SIGNED_IN event before the credential request resolves', async () => {
    const f = sessionFixture();
    let finish!: () => void;
    f.service.signIn = () =>
      new Promise((resolve) => {
        finish = () =>
          resolve({ ok: true, value: { email: 'old@example.test' } });
      });
    const { result } = f.mount();
    await act(async () => f.startup.resolve({ ok: true, value: null }));
    let signingIn!: Promise<boolean>;
    await act(async () => {
      signingIn = result.current.signIn('old@example.test', 'fixture-password');
    });
    await act(async () => f.emit('OLD@example.test'));
    await act(async () => {
      finish();
      f.oldRole.resolve({ ok: true, value: 'team' });
      expect(await signingIn).toBe(true);
    });
    expect(result.current.state).toEqual({
      status: 'authenticated',
      email: 'old@example.test',
      role: 'team',
    });
  });

  it('does not let the earlier SDK role check overwrite a later explicit verification', async () => {
    const f = sessionFixture();
    let finish!: () => void;
    f.service.signIn = () =>
      new Promise((resolve) => {
        finish = () =>
          resolve({ ok: true, value: { email: 'old@example.test' } });
      });
    f.service.getRole = vi
      .fn<TeamAuthService['getRole']>()
      .mockReturnValueOnce(f.oldRole.promise)
      .mockReturnValueOnce(f.newRole.promise);
    const { result } = f.mount();
    await act(async () => f.startup.resolve({ ok: true, value: null }));
    let signingIn!: Promise<boolean>;
    await act(async () => {
      signingIn = result.current.signIn('old@example.test', 'fixture-password');
    });
    await act(async () => f.emit('old@example.test'));
    expect(f.service.getRole).toHaveBeenCalledOnce();
    await act(async () => {
      finish();
      f.newRole.resolve({ ok: true, value: 'team' });
      expect(await signingIn).toBe(true);
    });
    await act(async () => f.oldRole.resolve({ ok: true, value: 'admin' }));
    expect(result.current.state).toEqual({
      status: 'authenticated',
      email: 'old@example.test',
      role: 'team',
    });
  });

  it('ignores a late credential response after another account is verified', async () => {
    const f = sessionFixture();
    let finish!: () => void;
    f.service.signIn = () =>
      new Promise((resolve) => {
        finish = () =>
          resolve({ ok: true, value: { email: 'old@example.test' } });
      });
    const { result } = f.mount();
    await act(async () => f.startup.resolve({ ok: true, value: null }));
    let signingIn!: Promise<boolean>;
    await act(async () => {
      signingIn = result.current.signIn('old@example.test', 'fixture-password');
    });
    await act(async () => {
      f.emit('new@example.test');
      f.newRole.resolve({ ok: true, value: 'team' });
    });
    await act(async () => {
      finish();
      f.oldRole.resolve({ ok: true, value: 'admin' });
      expect(await signingIn).toBe(false);
    });
    expect(f.service.getRole).not.toHaveBeenCalledWith('old@example.test');
    expect(result.current.state).toEqual({
      status: 'authenticated',
      email: 'new@example.test',
      role: 'team',
    });
  });

  it('prefers a newer same-account role check over an explicit sign-in result', async () => {
    const f = sessionFixture();
    f.service.signIn = async () => ({
      ok: true,
      value: { email: 'old@example.test' },
    });
    const { result } = f.mount();
    await act(async () => f.startup.resolve({ ok: true, value: null }));
    let signingIn!: Promise<boolean>;
    await act(async () => {
      signingIn = result.current.signIn('old@example.test', 'fixture-password');
    });
    f.service.getRole = () => f.newRole.promise;
    await act(async () => {
      f.emit('old@example.test');
      f.newRole.resolve({ ok: true, value: 'team' });
    });
    await act(async () => {
      f.oldRole.resolve({ ok: true, value: 'admin' });
      expect(await signingIn).toBe(false);
    });
    expect(result.current.state).toEqual({
      status: 'authenticated',
      email: 'old@example.test',
      role: 'team',
    });
  });

  it('retains ordinary explicit access-denied feedback when sign-out emits its own event', async () => {
    const f = sessionFixture();
    f.service.signIn = async () => ({
      ok: true,
      value: { email: 'old@example.test' },
    });
    f.signOut.mockImplementationOnce(async () => {
      f.emit(null);
      return { ok: true, value: null };
    });
    const { result } = f.mount();
    await act(async () => f.startup.resolve({ ok: true, value: null }));
    let signingIn!: Promise<boolean>;
    await act(async () => {
      signingIn = result.current.signIn('old@example.test', 'fixture-password');
    });
    await act(async () => {
      f.oldRole.resolve({ ok: true, value: null });
      expect(await signingIn).toBe(false);
    });
    expect(result.current.state).toEqual({
      status: 'signed-out',
      message: 'access-denied',
    });
    expect(f.signOut).toHaveBeenCalledOnce();
  });

  it('ignores the initial session after a newer signed-out event', async () => {
    const f = sessionFixture();
    const { result } = f.mount();
    act(() => f.emit(null));
    await act(async () => {
      f.startup.resolve({ ok: true, value: { email: 'old@example.test' } });
      f.oldRole.resolve({ ok: true, value: 'admin' });
    });
    expect(result.current.state).toEqual({ status: 'signed-out' });
    expect(f.service.getRole).not.toHaveBeenCalled();
  });

  it('ignores an obsolete startup failure after a newer session', async () => {
    const f = sessionFixture();
    const { result } = f.mount();
    await act(async () => {
      f.emit('new@example.test');
      f.newRole.resolve({ ok: true, value: 'team' });
    });
    await act(async () =>
      f.startup.reject(new Error('fixture startup failure')),
    );
    expect(result.current.state).toEqual({
      status: 'authenticated',
      email: 'new@example.test',
      role: 'team',
    });
  });

  it.each(['admin', null, 'failed', 'rejected'] as const)(
    'ignores an outdated role result (%s) after sign-out',
    async (role) => {
      const f = sessionFixture();
      const { result } = f.mount();
      await act(async () =>
        f.startup.resolve({ ok: true, value: { email: 'old@example.test' } }),
      );
      expect(f.service.getRole).toHaveBeenCalledOnce();
      act(() => f.emit(null));
      await act(async () => {
        if (role === 'rejected')
          f.oldRole.reject(new Error('fixture role failure'));
        else
          f.oldRole.resolve(
            role === 'failed' ? { ok: false } : { ok: true, value: role },
          );
      });
      expect(result.current.state).toEqual({ status: 'signed-out' });
      expect(f.signOut).not.toHaveBeenCalled();
    },
  );

  it('clears the old role while checking a different account', async () => {
    const f = sessionFixture();
    const { result } = f.mount();
    await act(async () => {
      f.startup.resolve({ ok: true, value: { email: 'old@example.test' } });
      f.oldRole.resolve({ ok: true, value: 'admin' });
    });
    expect(result.current.state.status).toBe('authenticated');
    act(() => f.emit('new@example.test'));
    expect(result.current.state).toEqual({ status: 'loading' });
    await act(async () => f.newRole.resolve({ ok: true, value: 'team' }));
    expect(result.current.state).toEqual({
      status: 'authenticated',
      email: 'new@example.test',
      role: 'team',
    });
  });

  it('does not sign out the new account when an older role check denies access', async () => {
    const f = sessionFixture();
    const { result } = f.mount();
    await act(async () =>
      f.startup.resolve({ ok: true, value: { email: 'old@example.test' } }),
    );
    await act(async () => {
      f.emit('new@example.test');
      f.newRole.resolve({ ok: true, value: 'team' });
    });
    await act(async () => f.oldRole.resolve({ ok: true, value: null }));
    expect(f.signOut).not.toHaveBeenCalled();
    expect(result.current.state).toEqual({
      status: 'authenticated',
      email: 'new@example.test',
      role: 'team',
    });
  });

  it('skips a queued role check if a newer sign-out arrives first', async () => {
    const f = sessionFixture();
    const { result } = f.mount();
    await act(async () => {
      f.emit('old@example.test');
      f.emit(null);
      f.startup.resolve({ ok: true, value: null });
      f.oldRole.resolve({ ok: true, value: 'admin' });
    });
    expect(f.service.getRole).not.toHaveBeenCalled();
    expect(result.current.state).toEqual({ status: 'signed-out' });
  });

  it('preserves the verified view during a same-account refresh', async () => {
    const f = sessionFixture();
    const { result } = f.mount();
    await act(async () => {
      f.startup.resolve({ ok: true, value: { email: 'old@example.test' } });
      f.oldRole.resolve({ ok: true, value: 'admin' });
    });
    f.service.getRole = () => f.newRole.promise;
    act(() => f.emit('OLD@example.test'));
    expect(result.current.state).toEqual({
      status: 'authenticated',
      email: 'old@example.test',
      role: 'admin',
    });
    await act(async () => f.newRole.resolve({ ok: true, value: 'team' }));
    expect(result.current.state).toEqual({
      status: 'authenticated',
      email: 'old@example.test',
      role: 'team',
    });
  });

  it.each(['success', 'failure', 'rejection'] as const)(
    'ignores an explicit sign-out completion (%s) after a newer account arrives',
    async (outcome) => {
      const f = sessionFixture();
      let finish!: (
        value: Awaited<ReturnType<TeamAuthService['signOut']>>,
      ) => void;
      let fail!: (error: Error) => void;
      f.signOut.mockReturnValueOnce(
        new Promise((resolve, reject) => {
          finish = resolve;
          fail = reject;
        }),
      );
      const { result } = f.mount();
      await act(async () => {
        f.startup.resolve({ ok: true, value: { email: 'old@example.test' } });
        f.oldRole.resolve({ ok: true, value: 'admin' });
      });
      let signingOut!: Promise<boolean>;
      act(() => {
        signingOut = result.current.signOut();
      });
      expect(result.current.signingOut).toBe(true);
      await act(async () => {
        f.emit(null);
        f.emit('new@example.test');
        f.newRole.resolve({ ok: true, value: 'team' });
      });
      await act(async () => {
        if (outcome === 'rejection') fail(new Error('fixture network failure'));
        else
          finish(
            outcome === 'success' ? { ok: true, value: null } : { ok: false },
          );
        expect(await signingOut).toBe(false);
      });
      expect(result.current.state).toEqual({
        status: 'authenticated',
        email: 'new@example.test',
        role: 'team',
      });
      expect(result.current.signingOut).toBe(false);
      await act(async () => {
        expect(await result.current.signOut()).toBe(true);
      });
      expect(f.signOut).toHaveBeenCalledTimes(2);
      expect(result.current.state.status).toBe('signed-out');
    },
  );

  it.each([true, false])(
    'handles the ordinary explicit sign-out event (confirmed: %s)',
    async (confirmed) => {
      const f = sessionFixture();
      f.signOut.mockImplementationOnce(async () => {
        f.emit(null);
        return confirmed ? { ok: true, value: null } : { ok: false };
      });
      const { result } = f.mount();
      await act(async () => {
        f.startup.resolve({ ok: true, value: { email: 'old@example.test' } });
        f.oldRole.resolve({ ok: true, value: 'admin' });
      });
      await act(async () => {
        expect(await result.current.signOut()).toBe(confirmed);
      });
      expect(result.current.state).toEqual(
        confirmed
          ? { status: 'signed-out' }
          : { status: 'error', message: 'sign-out' },
      );
      expect(result.current.signingOut).toBe(false);
    },
  );

  it('does not erase a newer explicit sign-in without a session event', async () => {
    const f = sessionFixture();
    let finish!: (
      value: Awaited<ReturnType<TeamAuthService['signOut']>>,
    ) => void;
    f.signOut.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { result } = f.mount();
    await act(async () => {
      f.startup.resolve({ ok: true, value: { email: 'old@example.test' } });
      f.oldRole.resolve({ ok: true, value: 'admin' });
    });
    let leaving!: Promise<boolean>;
    act(() => {
      leaving = result.current.signOut();
    });
    await act(async () => {
      f.newRole.resolve({ ok: true, value: 'team' });
      expect(
        await result.current.signIn('member@example.test', 'fixture-password'),
      ).toBe(true);
    });
    await act(async () => {
      finish({ ok: true, value: null });
      expect(await leaving).toBe(false);
    });
    expect(result.current.state).toEqual({
      status: 'authenticated',
      email: 'member@example.test',
      role: 'team',
    });
  });

  it('ignores a denied account sign-out completion after a newer session event', async () => {
    const f = sessionFixture();
    let finish!: (
      value: Awaited<ReturnType<TeamAuthService['signOut']>>,
    ) => void;
    f.signOut.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const { result } = f.mount();
    await act(async () => {
      f.startup.resolve({ ok: true, value: { email: 'old@example.test' } });
      f.oldRole.resolve({ ok: true, value: null });
    });
    expect(f.signOut).toHaveBeenCalledOnce();
    await act(async () => {
      f.emit(null);
      f.emit('new@example.test');
      f.newRole.resolve({ ok: true, value: 'team' });
    });
    await act(async () => finish({ ok: true, value: null }));
    expect(result.current.state).toEqual({
      status: 'authenticated',
      email: 'new@example.test',
      role: 'team',
    });
  });

  it('keeps the access-denied reason when sign-out emits its own session event', async () => {
    const f = sessionFixture();
    f.signOut.mockImplementationOnce(async () => {
      f.emit(null);
      return { ok: true, value: null };
    });
    const { result } = f.mount();
    await act(async () => {
      f.startup.resolve({ ok: true, value: { email: 'old@example.test' } });
      f.oldRole.resolve({ ok: true, value: null });
    });
    expect(f.signOut).toHaveBeenCalledOnce();
    expect(result.current.state).toEqual({
      status: 'signed-out',
      message: 'access-denied',
    });
  });
});

describe('late team sign-out focus', () => {
  it.each([
    ['en', 'portal', true],
    ['af', 'portal', true],
    ['en', 'portal', false],
    ['af', 'portal', false],
    ['en', 'sign-in', true],
    ['af', 'sign-in', true],
    ['en', 'sign-in', false],
    ['af', 'sign-in', false],
  ] as const)(
    'preserves focus outside the pending sign-out operation (%s, %s, success=%s)',
    async (language, page, success) => {
      const copy = translations[language].team;
      const isPortal = page === 'portal';
      const { service, signOut } = createService(isPortal ? 'team' : null, {
        email: 'fixture@example.test',
      });
      if (!isPortal) signOut.mockResolvedValueOnce({ ok: false });
      let finish!: (
        result: Awaited<ReturnType<TeamAuthService['signOut']>>,
      ) => void;
      signOut.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );

      render(
        <>
          <a href="/faq">FAQ fixture link</a>
          {isPortal ? (
            <PortalFixture service={service} language={language} />
          ) : (
            <SignInFixture
              service={service}
              language={language}
              onAuthenticated={vi.fn()}
            />
          )}
        </>,
      );
      const button = await screen.findByRole('button', {
        name: copy.signOutButton,
      });
      button.focus();
      fireEvent.click(button);
      expect(button).toBeDisabled();
      expect(
        screen.getByRole('heading', {
          name: isPortal ? copy.portalTitle : copy.signInTitle,
        }),
      ).toHaveFocus();

      const otherControl = isPortal
        ? screen.getByRole('link', { name: 'FAQ fixture link' })
        : screen.getByLabelText(copy.emailLabel);
      otherControl.focus();
      await act(async () =>
        finish(success ? { ok: true, value: null } : { ok: false }),
      );
      await waitFor(() => {
        if (success) {
          expect(screen.queryByText(copy.signOutError)).not.toBeInTheDocument();
          expect(
            screen.getByRole('button', { name: copy.signInButton }),
          ).toBeEnabled();
        } else {
          expect(screen.getByText(copy.signOutError)).toBeVisible();
          expect(
            screen.getByRole('button', { name: copy.signOutButton }),
          ).toBeEnabled();
        }
      });
      expect(otherControl).toHaveFocus();
      expect(signOut).toHaveBeenCalledTimes(isPortal ? 1 : 2);
    },
  );
});

describe('background session transition focus', () => {
  it.each(['en', 'af'] as const)(
    'restores portal focus when a background sign-out removes a focused control (%s)',
    async (language) => {
      const copy = translations[language].team;
      const { service } = createService('admin', {
        email: 'fixture@example.test',
      });
      let emit!: Parameters<TeamAuthService['onAuthStateChange']>[0];
      service.onAuthStateChange = (listener) => {
        emit = listener;
        return () => {};
      };
      render(<PortalFixture service={service} language={language} />);
      const input = await screen.findByLabelText(copy.memberEmailLabel);
      input.focus();
      await act(async () => emit(null));
      expect(input).not.toBeInTheDocument();
      expect(
        screen.getByRole('heading', { name: copy.portalTitle }),
      ).toHaveFocus();
      expect(
        screen.getByRole('button', { name: copy.signInButton }),
      ).toBeEnabled();
    },
  );

  it.each(['en', 'af'] as const)(
    'restores sign-in focus when another tab authenticates (%s)',
    async (language) => {
      const copy = translations[language].team;
      const { service } = createService('team');
      let emit!: Parameters<TeamAuthService['onAuthStateChange']>[0];
      service.onAuthStateChange = (listener) => {
        emit = listener;
        return () => {};
      };
      render(
        <SignInFixture
          service={service}
          language={language}
          onAuthenticated={vi.fn()}
        />,
      );
      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: copy.signInButton }),
        ).toBeEnabled(),
      );
      const password = screen.getByLabelText(copy.passwordLabel);
      password.focus();
      await act(async () => emit({ email: 'fixture@example.test' }));
      expect(password).not.toBeInTheDocument();
      expect(
        screen.getByRole('heading', { name: copy.signInTitle }),
      ).toHaveFocus();
      expect(
        screen.getByRole('button', { name: copy.portalLinkLabel }),
      ).toBeEnabled();
    },
  );

  it.each(['en', 'af'] as const)(
    'keeps the portal heading focused when the session changes (%s)',
    async (language) => {
      const copy = translations[language].team;
      const { service } = createService('team', {
        email: 'fixture@example.test',
      });
      let emit!: Parameters<TeamAuthService['onAuthStateChange']>[0];
      service.onAuthStateChange = (listener) => {
        emit = listener;
        return () => {};
      };
      render(<PortalFixture service={service} language={language} />);
      await screen.findByRole('button', { name: copy.signOutButton });
      const heading = screen.getByRole('heading', { name: copy.portalTitle });
      heading.focus();
      await act(async () => emit(null));
      expect(heading).toHaveFocus();
    },
  );

  it.each(['en', 'af'] as const)(
    'does not steal focus or remove the workspace on a same-account refresh (%s)',
    async (language) => {
      const copy = translations[language].team;
      const { service } = createService('admin', {
        email: 'fixture@example.test',
      });
      let emit!: Parameters<TeamAuthService['onAuthStateChange']>[0];
      service.onAuthStateChange = (listener) => {
        emit = listener;
        return () => {};
      };
      render(<PortalFixture service={service} language={language} />);
      const input = await screen.findByLabelText(copy.memberEmailLabel);
      input.focus();
      await act(async () => emit({ email: 'fixture@example.test' }));
      expect(input).toHaveFocus();
      expect(input).toBeInTheDocument();
    },
  );

  it.each(['en', 'af'] as const)(
    'leaves focus outside the team portal unchanged when the session ends (%s)',
    async (language) => {
      const { service } = createService('admin', {
        email: 'fixture@example.test',
      });
      let emit!: Parameters<TeamAuthService['onAuthStateChange']>[0];
      service.onAuthStateChange = (listener) => {
        emit = listener;
        return () => {};
      };
      render(
        <>
          <a href="/faq">FAQ fixture link</a>
          <PortalFixture service={service} language={language} />
        </>,
      );
      const input = await screen.findByLabelText(
        translations[language].team.memberEmailLabel,
      );
      input.focus();
      const link = screen.getByRole('link', { name: 'FAQ fixture link' });
      link.focus();
      await act(async () => emit(null));
      expect(link).toHaveFocus();
    },
  );
});

describe('team access pages', () => {
  it.each(['en', 'af'] as const)(
    'provides a sign-in recovery path when team access cannot be verified (%s)',
    async (language) => {
      const { service, signOut } = createService('admin', {
        email: 'admin@example.test',
      });
      service.getRole = vi.fn<TeamAuthService['getRole']>(async () => ({
        ok: false,
      }));
      const onSignIn = vi.fn();
      const copy = translations[language].team;

      render(
        <PortalFixture
          service={service}
          language={language}
          onSignIn={onSignIn}
        />,
      );

      expect(await screen.findByText(copy.accessCheckError)).toBeVisible();
      expect(screen.queryByText(copy.membersTitle)).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: copy.addMemberButton }),
      ).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: copy.signInButton }));
      expect(onSignIn).toHaveBeenCalledOnce();
      expect(service.listMembers).not.toHaveBeenCalled();
      expect(signOut).not.toHaveBeenCalled();
    },
  );

  it.each(['en', 'af'] as const)(
    'allows a fresh sign-out attempt after a failed portal sign-out (%s)',
    async (language) => {
      const { service, signOut } = createService('admin', {
        email: 'admin@example.test',
      });
      signOut.mockResolvedValueOnce({ ok: false });
      const onSignIn = vi.fn();
      const copy = translations[language].team;

      render(
        <PortalFixture
          service={service}
          language={language}
          onSignIn={onSignIn}
        />,
      );

      const button = await screen.findByRole('button', {
        name: copy.signOutButton,
      });
      button.focus();
      fireEvent.click(button);

      expect(await screen.findByText(copy.signOutError)).toBeVisible();
      expect(screen.queryByText(copy.membersTitle)).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: copy.addMemberButton }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('heading', { name: copy.portalTitle }),
      ).toHaveFocus();
      fireEvent.click(screen.getByRole('button', { name: copy.signOutButton }));
      const signInButton = await screen.findByRole('button', {
        name: copy.signInButton,
      });
      expect(signOut).toHaveBeenCalledTimes(2);
      expect(screen.queryByText(copy.signOutError)).not.toBeInTheDocument();
      expect(
        screen.getByRole('heading', { name: copy.portalTitle }),
      ).toHaveFocus();
      fireEvent.click(signInButton);
      expect(onSignIn).toHaveBeenCalledOnce();
    },
  );

  it.each(['en', 'af'] as const)(
    'locks the portal sign-out action while awaiting confirmation (%s)',
    async (language) => {
      const { service, signOut } = createService('team', {
        email: 'member@example.test',
      });
      let finish!: (
        result: Awaited<ReturnType<TeamAuthService['signOut']>>,
      ) => void;
      const pending = new Promise<
        Awaited<ReturnType<TeamAuthService['signOut']>>
      >((resolve) => {
        finish = resolve;
      });
      signOut.mockReturnValueOnce(pending);
      const copy = translations[language].team;
      render(<PortalFixture service={service} language={language} />);

      const button = await screen.findByRole('button', {
        name: copy.signOutButton,
      });
      fireEvent.click(button);
      expect(button).toBeDisabled();
      expect(button).toHaveTextContent(copy.signingOut);
      fireEvent.click(button);
      expect(signOut).toHaveBeenCalledOnce();
      finish({ ok: false });
      expect(await screen.findByText(copy.signOutError)).toBeVisible();
      expect(
        screen.getByRole('button', { name: copy.signOutButton }),
      ).toBeEnabled();
    },
  );

  it.each(['en', 'af'] as const)(
    'allows safe sign-out retry when an existing session has no team access (%s)',
    async (language) => {
      const { service, signOut } = createService(null, {
        email: 'visitor@example.test',
      });
      signOut.mockRejectedValueOnce(new Error('network unavailable'));
      const copy = translations[language].team;
      render(<PortalFixture service={service} language={language} />);

      expect(await screen.findByText(copy.signOutError)).toBeVisible();
      expect(service.listMembers).not.toHaveBeenCalled();
      expect(screen.queryByText(copy.membersTitle)).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: copy.signInButton }),
      ).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: copy.signOutButton }));
      expect(
        await screen.findByRole('button', { name: copy.signInButton }),
      ).toBeVisible();
      expect(signOut).toHaveBeenCalledTimes(2);
      expect(service.listMembers).not.toHaveBeenCalled();
    },
  );

  it('signs in a member with a team role and opens the portal', async () => {
    const { service } = createService('team');
    const onAuthenticated = vi.fn();

    render(
      <SignInFixture service={service} onAuthenticated={onAuthenticated} />,
    );

    const signInButton = await screen.findByRole('button', { name: 'Sign in' });
    await waitFor(() => expect(signInButton).toBeEnabled());
    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'member@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'a-test-password' },
    });
    fireEvent.click(signInButton);

    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledOnce());
    expect(
      await screen.findByRole('button', { name: 'Open team portal' }),
    ).toBeInTheDocument();
  });

  it('signs out authenticated accounts that have no team role', async () => {
    const { service, signOut } = createService(null);
    const onAuthenticated = vi.fn();

    render(
      <SignInFixture service={service} onAuthenticated={onAuthenticated} />,
    );

    const signInButton = await screen.findByRole('button', { name: 'Sign in' });
    await waitFor(() => expect(signInButton).toBeEnabled());
    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'visitor@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'a-test-password' },
    });
    fireEvent.click(signInButton);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This account does not have team access.',
    );
    expect(signOut).toHaveBeenCalledOnce();
    expect(onAuthenticated).not.toHaveBeenCalled();
  });

  it('reports a sign-out failure when rejecting a non-member account', async () => {
    const { service, signOut } = createService(null, null, true);

    render(<SignInFixture service={service} onAuthenticated={vi.fn()} />);

    const signInButton = await screen.findByRole('button', { name: 'Sign in' });
    await waitFor(() => expect(signInButton).toBeEnabled());
    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'visitor@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'a-test-password' },
    });
    fireEvent.click(signInButton);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You could not be signed out.',
    );
    expect(signOut).toHaveBeenCalledOnce();
  });

  it.each(['en', 'af'] as const)(
    'recovers a failed logout on the sign-in page without resubmitting credentials (%s)',
    async (language) => {
      const { service, signOut } = createService(null, {
        email: 'visitor@example.test',
      });
      signOut.mockResolvedValueOnce({ ok: false });
      let finish!: (
        result: Awaited<ReturnType<TeamAuthService['signOut']>>,
      ) => void;
      signOut.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
      service.signIn = vi.fn(service.signIn);
      const onAuthenticated = vi.fn();
      const copy = translations[language].team;

      render(
        <SignInFixture
          service={service}
          onAuthenticated={onAuthenticated}
          language={language}
        />,
      );

      expect(await screen.findByText(copy.signOutError)).toBeVisible();
      const retry = screen.getByRole('button', { name: copy.signOutButton });
      const signIn = screen.getByRole('button', { name: copy.signInButton });
      const reset = screen.getByRole('button', {
        name: copy.passwordResetLink,
      });
      retry.focus();
      fireEvent.click(retry);
      expect(retry).toBeDisabled();
      expect(retry).toHaveTextContent(copy.signingOut);
      expect(signIn).toBeDisabled();
      expect(reset).toBeDisabled();
      fireEvent.click(retry);
      fireEvent.submit(signIn.closest('form')!);
      expect(signOut).toHaveBeenCalledTimes(2);
      expect(service.signIn).not.toHaveBeenCalled();
      finish({ ok: false });
      await waitFor(() => expect(retry).toBeEnabled());
      expect(screen.getByRole('alert')).toHaveTextContent(copy.signOutError);
      fireEvent.click(retry);
      await waitFor(() => expect(retry).not.toBeInTheDocument());
      expect(screen.queryByText(copy.signOutError)).not.toBeInTheDocument();
      expect(signIn).toBeEnabled();
      expect(reset).toBeEnabled();
      expect(
        screen.getByRole('heading', { name: copy.signInTitle }),
      ).toHaveFocus();
      expect(signOut).toHaveBeenCalledTimes(3);
      expect(onAuthenticated).not.toHaveBeenCalled();
      expect(service.signIn).not.toHaveBeenCalled();
      expect(service.listMembers).not.toHaveBeenCalled();
    },
  );

  it('moves focus to the heading when switching between team auth forms', async () => {
    const { service } = createService(null);
    render(<SignInFixture service={service} onAuthenticated={vi.fn()} />);

    const resetLink = await screen.findByRole('button', {
      name: 'Need to set or reset your password?',
    });
    resetLink.focus();
    fireEvent.click(resetLink);
    expect(
      screen.getByRole('heading', { name: 'Set or reset your team password' }),
    ).toHaveFocus();

    const back = screen.getByRole('button', {
      name: 'Back to team sign in',
    });
    back.focus();
    fireEvent.click(back);
    expect(screen.getByRole('heading', { name: 'Team sign in' })).toHaveFocus();
  });

  it('discards the sign-in password when visiting reset but keeps the email', async () => {
    const { service, requestPasswordReset } = createService(null);
    render(<SignInFixture service={service} onAuthenticated={vi.fn()} />);

    fireEvent.change(await screen.findByLabelText('Email address'), {
      target: { value: 'member@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'synthetic-password' },
    });
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Need to set or reset your password?',
      }),
    );
    expect(screen.getByLabelText('Email address')).toHaveValue(
      'member@example.test',
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Back to team sign in' }),
    );
    expect(screen.getByLabelText('Email address')).toHaveValue(
      'member@example.test',
    );
    expect(screen.getByLabelText('Password')).toHaveValue('');
    expect(requestPasswordReset).not.toHaveBeenCalled();
  });

  it('keeps password-reset feedback in its form while the request is pending', async () => {
    const { service, requestPasswordReset } = createService(null);
    let finishReset: () => void = () => {};
    requestPasswordReset.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishReset = () => resolve({ ok: true, value: null });
        }),
    );
    render(<SignInFixture service={service} onAuthenticated={vi.fn()} />);

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Need to set or reset your password?',
      }),
    );
    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'member@example.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send password link' }));

    const back = screen.getByRole('button', {
      name: 'Back to team sign in',
    });
    expect(back).toBeDisabled();
    finishReset();
    expect(await screen.findByRole('status')).toHaveTextContent(
      'If an invited account matches that email, a password link has been sent.',
    );
    expect(back).toBeEnabled();
  });

  it.each(['sign-in', 'reset', 'update'] as const)(
    'prevents same-tick duplicate %s submissions and allows retry after failure',
    async (mode) => {
      if (mode === 'update') {
        window.history.replaceState(
          null,
          '',
          '/team/sign-in#access_token=test-token&type=recovery',
        );
      }
      const { service, requestPasswordReset, updatePassword } = createService(
        'team',
        mode === 'update' ? { email: 'member@example.test' } : null,
      );
      const signIn = vi.fn<TeamAuthService['signIn']>(async () => ({
        ok: false,
      }));
      service.signIn = signIn;
      const action =
        mode === 'sign-in'
          ? signIn
          : mode === 'reset'
            ? requestPasswordReset
            : updatePassword;
      let finish!: () => void;
      const pending = new Promise<{ ok: false }>((resolve) => {
        finish = () => resolve({ ok: false });
      });
      action.mockImplementation(() => pending);
      render(<SignInFixture service={service} onAuthenticated={vi.fn()} />);
      const copy = translations.en.team;
      if (mode === 'reset') {
        fireEvent.click(
          await screen.findByRole('button', { name: copy.passwordResetLink }),
        );
      }
      const button = await screen.findByRole('button', {
        name:
          mode === 'sign-in'
            ? copy.signInButton
            : mode === 'reset'
              ? copy.passwordResetSend
              : copy.passwordUpdateButton,
      });
      await waitFor(() => expect(button).toBeEnabled());
      if (mode !== 'update') {
        fireEvent.change(screen.getByLabelText(copy.emailLabel), {
          target: { value: 'member@example.test' },
        });
      }
      if (mode !== 'reset') {
        fireEvent.change(screen.getByLabelText(copy.passwordLabel), {
          target: { value: 'synthetic-password-12' },
        });
      }
      if (mode === 'update') {
        fireEvent.change(screen.getByLabelText(copy.confirmPasswordLabel), {
          target: { value: 'synthetic-password-12' },
        });
      }
      const form = button.closest('form')!;
      act(() => {
        fireEvent.submit(form);
        fireEvent.submit(form);
      });
      expect(action).toHaveBeenCalledTimes(1);
      expect(button).toBeDisabled();
      await act(async () => finish());
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(button).toBeEnabled();
      fireEvent.submit(form);
      expect(action).toHaveBeenCalledTimes(2);
      await act(async () => {});
    },
  );

  it('locks the submitted reset email until completion and clears stale feedback on edit', async () => {
    const { service, requestPasswordReset } = createService(null);
    let finishReset: () => void = () => {};
    requestPasswordReset.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishReset = () => resolve({ ok: true, value: null });
        }),
    );

    render(<SignInFixture service={service} onAuthenticated={vi.fn()} />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Need to set or reset your password?',
      }),
    );
    const email = screen.getByLabelText('Email address');
    fireEvent.change(email, { target: { value: 'first@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send password link' }));

    expect(email).toHaveAttribute('readonly');
    expect(requestPasswordReset).toHaveBeenCalledWith('first@example.test');
    finishReset();
    expect(await screen.findByRole('status')).toHaveTextContent(
      'If an invited account matches that email, a password link has been sent.',
    );
    expect(email).not.toHaveAttribute('readonly');

    fireEvent.change(email, { target: { value: 'second@example.test' } });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(requestPasswordReset).toHaveBeenCalledOnce();
  });

  it('locks sign-in credentials while the submitted request is pending', async () => {
    const { service } = createService('team');
    let finishSignIn: () => void = () => {};
    service.signIn = vi.fn<TeamAuthService['signIn']>(
      () =>
        new Promise((resolve) => {
          finishSignIn = () => resolve({ ok: false });
        }),
    );
    render(<SignInFixture service={service} onAuthenticated={vi.fn()} />);

    const signIn = await screen.findByRole('button', { name: 'Sign in' });
    await waitFor(() => expect(signIn).toBeEnabled());
    const email = screen.getByLabelText('Email address');
    const password = screen.getByLabelText('Password');
    fireEvent.change(email, { target: { value: 'member@example.test' } });
    fireEvent.change(password, { target: { value: 'synthetic-password' } });
    fireEvent.click(signIn);

    expect(email).toHaveAttribute('readonly');
    expect(password).toHaveAttribute('readonly');
    finishSignIn();
    await waitFor(() => expect(signIn).toBeEnabled());
    expect(email).not.toHaveAttribute('readonly');
    expect(password).not.toHaveAttribute('readonly');
  });

  it('locks recovery passwords during a save and preserves them on failure', async () => {
    window.history.replaceState(
      null,
      '',
      '/team/sign-in#access_token=test-token&type=recovery',
    );
    const { service, updatePassword } = createService('team', {
      email: 'member@example.test',
    });
    let finishUpdate: () => void = () => {};
    updatePassword.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishUpdate = () => resolve({ ok: false });
        }),
    );
    render(<SignInFixture service={service} onAuthenticated={vi.fn()} />);

    const password = await screen.findByLabelText('Password');
    const confirm = screen.getByLabelText('Confirm new password');
    fireEvent.change(password, { target: { value: 'a-new-password-12' } });
    fireEvent.change(confirm, { target: { value: 'a-new-password-12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }));

    expect(password).toHaveAttribute('readonly');
    expect(confirm).toHaveAttribute('readonly');
    expect(updatePassword).toHaveBeenCalledWith('a-new-password-12');
    finishUpdate();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The password could not be saved. Request a new link and try again.',
    );
    expect(password).not.toHaveAttribute('readonly');
    expect(confirm).not.toHaveAttribute('readonly');
    expect(password).toHaveValue('a-new-password-12');
    expect(confirm).toHaveValue('a-new-password-12');
  });

  function mountRecovery(language: Language = 'en') {
    window.history.replaceState(
      null,
      '',
      '/team/sign-in#access_token=test-token&type=recovery',
    );
    const fixture = createService('team', { email: 'old@example.test' });
    let emit!: Parameters<TeamAuthService['onAuthStateChange']>[0];
    fixture.service.onAuthStateChange = (listener) => {
      emit = listener;
      return () => {};
    };
    render(
      <>
        <a href="/faq">FAQ fixture link</a>
        <SignInFixture
          service={fixture.service}
          language={language}
          onAuthenticated={vi.fn()}
        />
      </>,
    );
    return { ...fixture, emit };
  }

  it.each(['en', 'af'] as const)(
    'discards recovery credentials when another account signs in (%s)',
    async (language) => {
      const f = mountRecovery(language);
      const copy = translations[language].team;
      fireEvent.change(await screen.findByLabelText(copy.passwordLabel), {
        target: { value: 'old-fixture-password' },
      });
      fireEvent.change(screen.getByLabelText(copy.confirmPasswordLabel), {
        target: { value: 'old-fixture-password' },
      });
      await act(async () => f.emit({ email: 'new@example.test' }));
      expect(
        screen.queryByLabelText(copy.confirmPasswordLabel),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: copy.portalLinkLabel }),
      ).toBeEnabled();
      expect(f.updatePassword).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])(
    'preserves focus ownership when recovery is invalidated (focus inside: %s)',
    async (inside) => {
      const f = mountRecovery();
      const password = await screen.findByLabelText('Password');
      const link = screen.getByRole('link', { name: 'FAQ fixture link' });
      (inside ? password : link).focus();
      await act(async () => f.emit({ email: 'new@example.test' }));
      expect(
        screen.getByRole('button', { name: 'Open team portal' }),
      ).toBeEnabled();
      expect(
        inside ? screen.getByRole('heading', { name: 'Team sign in' }) : link,
      ).toHaveFocus();
    },
  );

  it('discards recovery credentials after the session ends, even if the same member returns', async () => {
    const f = mountRecovery();
    fireEvent.change(await screen.findByLabelText('Password'), {
      target: { value: 'old-fixture-password' },
    });
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'old-fixture-password' },
    });
    await act(async () => f.emit(null));
    expect(screen.getByLabelText('Password')).toHaveValue('');
    expect(
      screen.queryByLabelText('Confirm new password'),
    ).not.toBeInTheDocument();
    await act(async () => f.emit({ email: 'old@example.test' }));
    expect(
      screen.getByRole('button', { name: 'Open team portal' }),
    ).toBeEnabled();
    expect(
      screen.queryByLabelText('Confirm new password'),
    ).not.toBeInTheDocument();
    expect(f.updatePassword).not.toHaveBeenCalled();
  });

  it.each(['success', 'failure', 'rejection'] as const)(
    'ignores obsolete password update feedback (%s) after an account switch',
    async (outcome) => {
      const f = mountRecovery();
      let complete!: (
        value: Awaited<ReturnType<TeamAuthService['updatePassword']>>,
      ) => void;
      let fail!: (error: Error) => void;
      f.updatePassword.mockReturnValueOnce(
        new Promise((resolve, reject) => {
          complete = resolve;
          fail = reject;
        }),
      );
      fireEvent.change(await screen.findByLabelText('Password'), {
        target: { value: 'old-fixture-password' },
      });
      fireEvent.change(screen.getByLabelText('Confirm new password'), {
        target: { value: 'old-fixture-password' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save password' }));
      expect(f.updatePassword).toHaveBeenCalledOnce();
      await act(async () => f.emit({ email: 'new@example.test' }));
      await act(async () => {
        if (outcome === 'rejection') fail(new Error('fixture network failure'));
        else
          complete(
            outcome === 'success' ? { ok: true, value: null } : { ok: false },
          );
      });
      expect(
        screen.getByRole('button', { name: 'Open team portal' }),
      ).toBeEnabled();
      expect(
        screen.queryByLabelText('Confirm new password'),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText(translations.en.team.passwordUpdateSuccess),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText(translations.en.team.passwordUpdateError),
      ).not.toBeInTheDocument();
      expect(f.updatePassword).toHaveBeenCalledOnce();
    },
  );

  it('preserves the recovery draft and normal success on a same-account refresh', async () => {
    const f = mountRecovery();
    const password = await screen.findByLabelText('Password');
    const confirm = screen.getByLabelText('Confirm new password');
    fireEvent.change(password, { target: { value: 'same-fixture-password' } });
    fireEvent.change(confirm, { target: { value: 'same-fixture-password' } });
    password.focus();
    await act(async () => f.emit({ email: 'OLD@example.test' }));
    expect(password).toHaveFocus();
    expect(password).toHaveValue('same-fixture-password');
    expect(confirm).toHaveValue('same-fixture-password');
    f.updatePassword.mockImplementationOnce(async () => {
      f.emit({ email: 'old@example.test' });
      return { ok: true, value: null };
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      translations.en.team.passwordUpdateSuccess,
    );
    expect(f.updatePassword).toHaveBeenCalledOnce();
  });

  it('clears the previous account password receipt when a newer member arrives', async () => {
    const f = mountRecovery();
    fireEvent.change(await screen.findByLabelText('Password'), {
      target: { value: 'old-fixture-password' },
    });
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'old-fixture-password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      translations.en.team.passwordUpdateSuccess,
    );
    await act(async () => f.emit({ email: 'new@example.test' }));
    expect(
      screen.queryByText(translations.en.team.passwordUpdateSuccess),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Open team portal' }),
    ).toBeEnabled();
    expect(f.updatePassword).toHaveBeenCalledOnce();
  });

  it('sends a generic password reset request for the normalized email', async () => {
    const { service, requestPasswordReset } = createService(null);

    render(<SignInFixture service={service} onAuthenticated={vi.fn()} />);

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Need to set or reset your password?',
      }),
    );
    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: '  MEMBER@example.test ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send password link' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'If an invited account matches that email, a password link has been sent.',
    );
    expect(requestPasswordReset).toHaveBeenCalledWith('member@example.test');
  });

  it('reports password reset request failures', async () => {
    const { service, requestPasswordReset } = createService(null);
    requestPasswordReset.mockResolvedValue({ ok: false });

    render(<SignInFixture service={service} onAuthenticated={vi.fn()} />);

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Need to set or reset your password?',
      }),
    );
    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'member@example.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send password link' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The password link could not be sent. Try again later.',
    );
  });

  it('sets a password from a Supabase recovery session', async () => {
    window.history.replaceState(
      null,
      '',
      '/team/sign-in#access_token=test-token&type=recovery',
    );
    const { service, updatePassword } = createService('team', {
      email: 'member@example.test',
    });

    render(<SignInFixture service={service} onAuthenticated={vi.fn()} />);

    fireEvent.change(await screen.findByLabelText('Password'), {
      target: { value: 'a-new-password-12' },
    });
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'a-new-password-12' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Password saved. Open the team portal to continue.',
    );
    expect(updatePassword).toHaveBeenCalledWith('a-new-password-12');
    expect(
      screen.getByRole('button', { name: 'Open team portal' }),
    ).toBeInTheDocument();
  });

  it('rejects mismatched passwords without updating the account', async () => {
    window.history.replaceState(
      null,
      '',
      '/team/sign-in#access_token=test-token&type=recovery',
    );
    const { service, updatePassword } = createService('team', {
      email: 'member@example.test',
    });

    render(<SignInFixture service={service} onAuthenticated={vi.fn()} />);

    fireEvent.change(await screen.findByLabelText('Password'), {
      target: { value: 'a-new-password-12' },
    });
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'different-password-12' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Passwords do not match.',
    );
    expect(updatePassword).not.toHaveBeenCalled();
  });

  it('reports password update failures', async () => {
    window.history.replaceState(
      null,
      '',
      '/team/sign-in#access_token=test-token&type=recovery',
    );
    const { service, updatePassword } = createService('team', {
      email: 'member@example.test',
    });
    updatePassword.mockResolvedValue({ ok: false });

    render(<SignInFixture service={service} onAuthenticated={vi.fn()} />);

    fireEvent.change(await screen.findByLabelText('Password'), {
      target: { value: 'a-new-password-12' },
    });
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'a-new-password-12' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The password could not be saved. Request a new link and try again.',
    );
  });

  it.each(['en', 'af'] as const)(
    'keeps keyboard focus on the email when adding a team member in %s',
    async (language) => {
      const { service, addTeamMember } = createService('admin', {
        email: 'admin@example.test',
      });
      const copy = translations[language].team;
      let finish!: (
        result: Awaited<ReturnType<TeamAuthService['addTeamMember']>>,
      ) => void;
      addTeamMember.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
      render(<PortalFixture service={service} language={language} />);
      const input = await screen.findByLabelText(copy.memberEmailLabel);
      const add = screen.getByRole('button', { name: copy.addMemberButton });
      await waitFor(() => expect(add).toBeEnabled());
      fireEvent.change(input, { target: { value: 'candidate@example.test' } });
      add.focus();
      fireEvent.click(add);
      expect(add).toBeDisabled();
      expect(input).toHaveFocus();
      expect(input).toHaveAttribute('readonly');
      await act(async () => finish({ ok: false }));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        copy.addMemberError,
      );
      expect(input).toHaveValue('candidate@example.test');
      expect(input).toHaveFocus();
      expect(add).toBeEnabled();
      fireEvent.submit(input.closest('form')!);
      await waitFor(() => expect(input).toHaveValue(''));
      expect(input).toHaveFocus();
      expect(addTeamMember).toHaveBeenCalledTimes(2);
    },
  );

  it('does not steal focus when a visitor moves elsewhere during team addition', async () => {
    const { service, addTeamMember } = createService('admin', {
      email: 'admin@example.test',
    });
    let finish!: () => void;
    addTeamMember.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ ok: true, value: null });
        }),
    );
    render(<PortalFixture service={service} />);
    const email = await screen.findByLabelText(
      translations.en.team.memberEmailLabel,
    );
    const add = screen.getByRole('button', {
      name: translations.en.team.addMemberButton,
    });
    await waitFor(() => expect(add).toBeEnabled());
    fireEvent.change(email, { target: { value: 'new@example.test' } });
    add.focus();
    fireEvent.click(add);
    expect(email).toHaveFocus();
    const signOut = screen.getByRole('button', {
      name: translations.en.team.signOutButton,
    });
    signOut.focus();
    await act(async () => finish());
    await waitFor(() => expect(add).toBeEnabled());
    expect(signOut).toHaveFocus();
  });

  it('waits for the initial team list before accepting membership changes', async () => {
    const { service, addTeamMember } = createService('admin', {
      email: 'admin@example.test',
    });
    let finishList: () => void = () => {};
    const listResult = new Promise<
      Awaited<ReturnType<TeamAuthService['listMembers']>>
    >((resolve) => {
      finishList = () => resolve({ ok: true, value: [] });
    });
    service.listMembers = vi.fn<TeamAuthService['listMembers']>(
      () => listResult,
    );
    render(<PortalFixture service={service} />);
    const input = await screen.findByLabelText('Team member email');
    const add = screen.getByRole('button', { name: 'Add team member' });
    expect(input).toHaveAttribute('readonly');
    expect(add).toBeDisabled();

    finishList();
    await waitFor(() => expect(add).toBeEnabled());
    expect(input).not.toHaveAttribute('readonly');
    expect(addTeamMember).not.toHaveBeenCalled();
  });

  it('prevents overlapping team changes during an add and its list refresh', async () => {
    const { service, addTeamMember } = createService('admin', {
      email: 'admin@example.test',
    });
    const existing = {
      email: 'member@example.test',
      role: 'team' as const,
      created_at: '2026-01-01',
    };
    const list = vi.fn<TeamAuthService['listMembers']>();
    list.mockResolvedValueOnce({ ok: true, value: [existing] });
    let finishList: () => void = () => {};
    list.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishList = () => resolve({ ok: true, value: [existing] });
        }),
    );
    service.listMembers = list;
    let finishAdd: () => void = () => {};
    addTeamMember.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishAdd = () => resolve({ ok: true, value: null });
        }),
    );
    const remove = vi.fn<TeamAuthService['removeTeamMember']>(async () => ({
      ok: true,
      value: null,
    }));
    service.removeTeamMember = remove;
    render(<PortalFixture service={service} />);

    const removeButton = await screen.findByRole('button', {
      name: 'Remove access: member@example.test',
    });
    const input = screen.getByLabelText('Team member email');
    const add = screen.getByRole('button', { name: 'Add team member' });
    fireEvent.change(input, { target: { value: 'new@example.test' } });
    fireEvent.click(add);

    expect(input).toHaveAttribute('readonly');
    expect(add).toBeDisabled();
    expect(removeButton).toBeDisabled();
    finishAdd();
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(removeButton).toBeDisabled();
    expect(add).toBeDisabled();
    finishList();

    await waitFor(() => expect(add).toBeEnabled());
    expect(removeButton).toBeEnabled();
    expect(input).not.toHaveAttribute('readonly');
    expect(addTeamMember).toHaveBeenCalledOnce();
    expect(remove).not.toHaveBeenCalled();
  });

  it('blocks other team changes during removal and restores the controls after failure', async () => {
    const { service, addTeamMember } = createService('admin', {
      email: 'admin@example.test',
    });
    const members = ['first@example.test', 'second@example.test'].map(
      (email) => ({ email, role: 'team' as const, created_at: '2026-01-01' }),
    );
    service.listMembers = vi.fn<TeamAuthService['listMembers']>(async () => ({
      ok: true,
      value: members,
    }));
    let finishRemove: () => void = () => {};
    const remove = vi.fn<TeamAuthService['removeTeamMember']>(
      () =>
        new Promise((resolve) => {
          finishRemove = () => resolve({ ok: false });
        }),
    );
    service.removeTeamMember = remove;
    const confirmation = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      render(<PortalFixture service={service} />);
      const first = await screen.findByRole('button', {
        name: 'Remove access: first@example.test',
      });
      const second = screen.getByRole('button', {
        name: 'Remove access: second@example.test',
      });
      const input = screen.getByLabelText('Team member email');
      const add = screen.getByRole('button', { name: 'Add team member' });
      fireEvent.change(input, { target: { value: 'new@example.test' } });
      fireEvent.click(first);

      expect(first).toBeDisabled();
      expect(second).toBeDisabled();
      expect(add).toBeDisabled();
      expect(input).toHaveAttribute('readonly');
      expect(remove).toHaveBeenCalledWith('first@example.test');
      finishRemove();
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Team access could not be removed. Try again.',
      );
      expect(first).toBeEnabled();
      expect(second).toBeEnabled();
      expect(add).toBeEnabled();
      expect(input).not.toHaveAttribute('readonly');
      expect(input).toHaveValue('new@example.test');
      expect(remove).toHaveBeenCalledOnce();
      expect(addTeamMember).not.toHaveBeenCalled();
    } finally {
      confirmation.mockRestore();
    }
  });

  it('keeps keyboard focus in team access when a removed member disappears', async () => {
    const { service } = createService('admin', { email: 'admin@example.test' });
    const member = {
      email: 'member@example.test',
      role: 'team' as const,
      created_at: '2026-01-01',
    };
    const list = vi.mocked(service.listMembers);
    list.mockResolvedValueOnce({ ok: true, value: [member] });
    list.mockResolvedValueOnce({ ok: true, value: [] });
    const confirmation = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      render(<PortalFixture service={service} />);
      const remove = await screen.findByRole('button', {
        name: 'Remove access: member@example.test',
      });
      remove.focus();
      fireEvent.click(remove);
      await waitFor(() => expect(remove).not.toBeInTheDocument());
      expect(
        screen.getByRole('heading', { name: 'Team access' }),
      ).toHaveFocus();
      expect(
        screen.getByRole('button', { name: 'Add team member' }),
      ).toBeEnabled();
      expect(list).toHaveBeenCalledTimes(2);
    } finally {
      confirmation.mockRestore();
    }
  });

  it.each(['en', 'af'] as const)(
    'identifies the exact removal target in %s and honours cancellation',
    async (language) => {
      const { service } = createService('admin', {
        email: 'admin@example.test',
      });
      const firstEmail = 'first@example.test';
      const secondEmail = 'second@example.test';
      const members = [firstEmail, secondEmail].map((email) => ({
        email,
        role: 'team' as const,
        created_at: '2026-01-01',
      }));
      vi.mocked(service.listMembers).mockResolvedValueOnce({
        ok: true,
        value: members,
      });
      vi.mocked(service.listMembers).mockResolvedValueOnce({
        ok: true,
        value: [members[0]!],
      });
      const remove = vi.spyOn(service, 'removeTeamMember');
      const confirm = vi
        .spyOn(window, 'confirm')
        .mockReturnValueOnce(false)
        .mockReturnValueOnce(true);
      const copy = translations[language].team;
      try {
        render(<PortalFixture service={service} language={language} />);
        const first = await screen.findByRole('button', {
          name: `${copy.removeMemberButton}: ${firstEmail}`,
        });
        const second = screen.getByRole('button', {
          name: `${copy.removeMemberButton}: ${secondEmail}`,
        });
        second.focus();
        fireEvent.click(second);
        expect(confirm).toHaveBeenLastCalledWith(
          expect.stringContaining(secondEmail),
        );
        expect(confirm.mock.calls[0]?.[0]).not.toContain(firstEmail);
        expect(remove).not.toHaveBeenCalled();
        expect(second).toHaveFocus();
        fireEvent.click(second);
        await waitFor(() => expect(second).not.toBeInTheDocument());
        expect(remove).toHaveBeenCalledExactlyOnceWith(secondEmail);
        expect(first).toBeInTheDocument();
      } finally {
        confirm.mockRestore();
      }
    },
  );

  it('does not move focus or change team access when cancelling a removal', async () => {
    const { service } = createService('admin', { email: 'admin@example.test' });
    vi.mocked(service.listMembers).mockResolvedValue({
      ok: true,
      value: [
        {
          email: 'member@example.test',
          role: 'team',
          created_at: '2026-01-01',
        },
      ],
    });
    const removeMember = vi.spyOn(service, 'removeTeamMember');
    const confirmation = vi.spyOn(window, 'confirm').mockReturnValue(false);
    try {
      render(<PortalFixture service={service} language="af" />);
      const remove = await screen.findByRole('button', {
        name: 'Verwyder toegang: member@example.test',
      });
      remove.focus();
      fireEvent.click(remove);
      expect(remove).toHaveFocus();
      expect(remove).toBeEnabled();
      expect(removeMember).not.toHaveBeenCalled();
      expect(service.listMembers).toHaveBeenCalledOnce();
    } finally {
      confirmation.mockRestore();
    }
  });

  it('allows admins to add team members while team members cannot manage access', async () => {
    const admin = createService('admin', { email: 'admin@example.test' });

    render(<PortalFixture service={admin.service} />);

    const input = await screen.findByLabelText('Team member email');
    const add = screen.getByRole('button', { name: 'Add team member' });
    await waitFor(() => expect(add).toBeEnabled());
    fireEvent.change(input, {
      target: { value: 'new-member@example.test' },
    });
    fireEvent.click(add);

    await waitFor(() =>
      expect(admin.addTeamMember).toHaveBeenCalledWith(
        'new-member@example.test',
      ),
    );
    expect(await screen.findByText(/Team access added/)).toBeInTheDocument();

    cleanup();
    const member = createService('team', { email: 'member@example.test' });
    render(<PortalFixture service={member.service} />);

    expect(await screen.findAllByText('Team member')).toHaveLength(2);
    expect(
      screen.queryByRole('heading', { name: 'Team access' }),
    ).not.toBeInTheDocument();
  });
  it('translates password reset feedback even when the language changes during the request', async () => {
    const { service, requestPasswordReset } = createService(null);
    const onAuthenticated = vi.fn();
    let finishReset: () => void = () => {};
    requestPasswordReset.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishReset = () => resolve({ ok: true, value: null });
        }),
    );
    const { rerender } = render(
      <SignInFixture service={service} onAuthenticated={onAuthenticated} />,
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: translations.en.team.passwordResetLink,
      }),
    );
    fireEvent.change(screen.getByLabelText(translations.en.team.emailLabel), {
      target: { value: 'member@example.test' },
    });
    fireEvent.click(
      screen.getByRole('button', {
        name: translations.en.team.passwordResetSend,
      }),
    );
    rerender(
      <SignInFixture
        service={service}
        onAuthenticated={onAuthenticated}
        language="af"
      />,
    );
    expect(
      screen.getByLabelText(translations.af.team.emailLabel),
    ).toHaveAttribute('readonly');
    finishReset();
    expect(await screen.findByRole('status')).toHaveTextContent(
      translations.af.team.passwordResetRequestSuccess,
    );
    rerender(
      <SignInFixture service={service} onAuthenticated={onAuthenticated} />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      translations.en.team.passwordResetRequestSuccess,
    );
    expect(requestPasswordReset).toHaveBeenCalledOnce();
  });

  it('prevents same-tick duplicate adds and keeps access changes locked through the refresh', async () => {
    const { service, addTeamMember } = createService('admin', {
      email: 'admin@example.test',
    });
    const existing: TeamMember = {
      email: 'existing@example.test',
      role: 'team',
      created_at: '2026-01-01',
    };
    const list = vi.mocked(service.listMembers);
    list.mockResolvedValueOnce({ ok: true, value: [existing] });
    let finishAdd: () => void = () => {};
    const pendingAdd = new Promise<
      Awaited<ReturnType<TeamAuthService['addTeamMember']>>
    >((resolve) => {
      finishAdd = () => resolve({ ok: true, value: null });
    });
    addTeamMember.mockReturnValue(pendingAdd);
    let finishList: () => void = () => {};
    list.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishList = () =>
            resolve({
              ok: true,
              value: [existing, { ...existing, email: 'new@example.test' }],
            });
        }),
    );
    const remove = vi.spyOn(service, 'removeTeamMember');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      render(<PortalFixture service={service} />);
      const input = await screen.findByLabelText('Team member email');
      const add = screen.getByRole('button', { name: 'Add team member' });
      const removeButton = await screen.findByRole('button', {
        name: 'Remove access: existing@example.test',
      });
      const form = input.closest('form')!;
      fireEvent.change(input, { target: { value: 'new@example.test' } });
      act(() => {
        fireEvent.submit(form);
        fireEvent.submit(form);
        fireEvent.click(removeButton);
      });
      expect(addTeamMember).toHaveBeenCalledOnce();
      expect(remove).not.toHaveBeenCalled();
      expect(confirm).not.toHaveBeenCalled();
      expect(add).toBeDisabled();
      await act(async () => finishAdd());
      expect(list).toHaveBeenCalledTimes(2);
      expect(add).toBeDisabled();
      fireEvent.submit(form);
      expect(addTeamMember).toHaveBeenCalledOnce();
      await act(async () => finishList());
      expect(await screen.findByText('new@example.test')).toBeInTheDocument();
      expect(add).toBeEnabled();
    } finally {
      confirm.mockRestore();
    }
  });

  it('prevents same-tick duplicate removal or an overlapping addition and releases after failure', async () => {
    const { service, addTeamMember } = createService('admin', {
      email: 'admin@example.test',
    });
    vi.mocked(service.listMembers).mockResolvedValue({
      ok: true,
      value: [
        {
          email: 'existing@example.test',
          role: 'team',
          created_at: '2026-01-01',
        },
      ],
    });
    let finishRemoval: () => void = () => {};
    const pending = new Promise<
      Awaited<ReturnType<TeamAuthService['removeTeamMember']>>
    >((resolve) => {
      finishRemoval = () => resolve({ ok: false });
    });
    const remove = vi
      .spyOn(service, 'removeTeamMember')
      .mockReturnValueOnce(pending)
      .mockReturnValue(pending);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      render(<PortalFixture service={service} language="af" />);
      const copy = translations.af.team;
      const removeButton = await screen.findByRole('button', {
        name: `${copy.removeMemberButton}: existing@example.test`,
      });
      const add = screen.getByRole('button', { name: copy.addMemberButton });
      const input = screen.getByLabelText(copy.memberEmailLabel);
      fireEvent.change(input, { target: { value: 'new@example.test' } });
      act(() => {
        fireEvent.click(removeButton);
        fireEvent.click(removeButton);
        fireEvent.submit(input.closest('form')!);
      });
      expect(remove).toHaveBeenCalledOnce();
      expect(confirm).toHaveBeenCalledOnce();
      expect(addTeamMember).not.toHaveBeenCalled();
      expect(add).toBeDisabled();
      await act(async () => finishRemoval());
      expect(await screen.findByRole('alert')).toHaveTextContent(
        copy.removeMemberError,
      );
      expect(add).toBeEnabled();
      expect(removeButton).toBeEnabled();
      fireEvent.click(add);
      expect(addTeamMember).toHaveBeenCalledWith('new@example.test');
      await waitFor(() => expect(add).toBeEnabled());
    } finally {
      confirm.mockRestore();
    }
  });

  it('prevents two same-tick list retries while keeping the retry focus and recovery', async () => {
    const { service } = createService('admin', { email: 'admin@example.test' });
    const list = vi.mocked(service.listMembers);
    list.mockResolvedValueOnce({ ok: false });
    let finishList: () => void = () => {};
    const pending = new Promise<
      Awaited<ReturnType<TeamAuthService['listMembers']>>
    >((resolve) => {
      finishList = () => resolve({ ok: true, value: [] });
    });
    list.mockReturnValue(pending);
    render(<PortalFixture service={service} />);
    const retry = await screen.findByRole('button', {
      name: translations.en.team.retryMembersButton,
    });
    act(() => {
      fireEvent.click(retry);
      fireEvent.click(retry);
    });
    expect(list).toHaveBeenCalledTimes(2);
    expect(retry).toBeDisabled();
    expect(
      screen.getByRole('heading', { name: translations.en.team.membersTitle }),
    ).toHaveFocus();
    await act(async () => finishList());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: translations.en.team.addMemberButton,
      }),
    ).toBeEnabled();
  });

  it.each(['add', 'remove'] as const)(
    'does not refresh the team list after signing out during a pending %s',
    async (operation) => {
      const { service, addTeamMember } = createService('admin', {
        email: 'admin@example.test',
      });
      const list = vi.mocked(service.listMembers);
      list.mockResolvedValue({
        ok: true,
        value: [
          {
            email: 'member@example.test',
            role: 'team',
            created_at: '2026-01-01',
          },
        ],
      });
      let finish!: () => void;
      const pending = new Promise<
        Awaited<ReturnType<TeamAuthService['addTeamMember']>>
      >((resolve) => {
        finish = () => resolve({ ok: true, value: null });
      });
      addTeamMember.mockReturnValue(pending);
      const remove = vi
        .spyOn(service, 'removeTeamMember')
        .mockReturnValue(pending);
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
      try {
        render(<PortalFixture service={service} />);
        const removeButton = await screen.findByRole('button', {
          name: `${translations.en.team.removeMemberButton}: member@example.test`,
        });
        const addButton = screen.getByRole('button', {
          name: translations.en.team.addMemberButton,
        });
        if (operation === 'add') {
          fireEvent.change(
            screen.getByLabelText(translations.en.team.memberEmailLabel),
            { target: { value: 'new@example.test' } },
          );
          fireEvent.click(addButton);
          expect(addTeamMember).toHaveBeenCalledOnce();
        } else {
          fireEvent.click(removeButton);
          expect(remove).toHaveBeenCalledOnce();
        }
        fireEvent.click(
          screen.getByRole('button', {
            name: translations.en.team.signOutButton,
          }),
        );
        expect(
          await screen.findByRole('button', {
            name: translations.en.team.signInButton,
          }),
        ).toBeVisible();
        await act(async () => finish());
        expect(list).toHaveBeenCalledOnce();
        expect(
          screen.queryByRole('heading', {
            name: translations.en.team.membersTitle,
          }),
        ).not.toBeInTheDocument();
      } finally {
        confirm.mockRestore();
      }
    },
  );

  it('does not refresh the new administrator list when a former administrator request completes', async () => {
    const { service, addTeamMember } = createService('admin', {
      email: 'first-admin@example.test',
    });
    let changeSession!: Parameters<TeamAuthService['onAuthStateChange']>[0];
    service.onAuthStateChange = (listener) => {
      changeSession = listener;
      return () => {};
    };
    const list = vi.mocked(service.listMembers);
    list
      .mockResolvedValueOnce({
        ok: true,
        value: [
          { email: 'old@example.test', role: 'team', created_at: '2026-01-01' },
        ],
      })
      .mockResolvedValue({
        ok: true,
        value: [
          {
            email: 'current@example.test',
            role: 'team',
            created_at: '2026-01-01',
          },
        ],
      });
    let finish!: () => void;
    addTeamMember.mockReturnValue(
      new Promise((resolve) => {
        finish = () => resolve({ ok: true, value: null });
      }),
    );
    render(<PortalFixture service={service} />);
    expect(await screen.findByText('old@example.test')).toBeVisible();
    fireEvent.change(
      screen.getByLabelText(translations.en.team.memberEmailLabel),
      {
        target: { value: 'pending@example.test' },
      },
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: translations.en.team.addMemberButton,
      }),
    );
    expect(addTeamMember).toHaveBeenCalledOnce();
    await act(async () =>
      changeSession({ email: 'second-admin@example.test' }),
    );
    expect(await screen.findByText('current@example.test')).toBeVisible();
    expect(screen.queryByText('old@example.test')).not.toBeInTheDocument();
    expect(
      screen.getByLabelText(translations.en.team.memberEmailLabel),
    ).toHaveValue('');
    await act(async () => finish());
    expect(list).toHaveBeenCalledTimes(2);
    expect(
      screen.getByRole('button', {
        name: translations.en.team.addMemberButton,
      }),
    ).toBeEnabled();
    expect(
      screen.queryByText(translations.en.team.addMemberSuccess),
    ).not.toBeInTheDocument();
  });

  it('keeps a pending member add in the chosen language without starting an extra list request', async () => {
    const { service, addTeamMember } = createService('admin', {
      email: 'admin@example.test',
    });
    const list = vi.mocked(service.listMembers);
    let finishAdd: () => void = () => {};
    addTeamMember.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishAdd = () => resolve({ ok: true, value: null });
        }),
    );
    const { rerender } = render(<PortalFixture service={service} />);
    const add = await screen.findByRole('button', {
      name: translations.en.team.addMemberButton,
    });
    await waitFor(() => expect(add).toBeEnabled());
    expect(list).toHaveBeenCalledOnce();
    fireEvent.change(
      screen.getByLabelText(translations.en.team.memberEmailLabel),
      { target: { value: 'new@example.test' } },
    );
    fireEvent.click(add);
    rerender(<PortalFixture service={service} language="af" />);
    expect(
      screen.getByRole('button', {
        name: translations.af.team.addMemberButton,
      }),
    ).toBeDisabled();
    finishAdd();
    expect(await screen.findByRole('status')).toHaveTextContent(
      translations.af.team.addMemberSuccess,
    );
    await waitFor(() =>
      expect(
        screen.getByRole('button', {
          name: translations.af.team.addMemberButton,
        }),
      ).toBeEnabled(),
    );
    expect(list).toHaveBeenCalledTimes(2);
    rerender(<PortalFixture service={service} />);
    expect(screen.getByRole('status')).toHaveTextContent(
      translations.en.team.addMemberSuccess,
    );
    expect(addTeamMember).toHaveBeenCalledOnce();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('translates an existing load error without refetching the team list on language change', async () => {
    const { service } = createService('admin', { email: 'admin@example.test' });
    const list = vi.mocked(service.listMembers);
    list.mockResolvedValue({ ok: false });
    const { rerender } = render(<PortalFixture service={service} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      translations.en.team.loadMembersError,
    );
    rerender(<PortalFixture service={service} language="af" />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      translations.af.team.loadMembersError,
    );
    expect(list).toHaveBeenCalledOnce();
  });
  it('offers a focused bilingual retry after initial member-list failure', async () => {
    const { service, addTeamMember } = createService('admin', {
      email: 'admin@example.test',
    });
    const list = vi.mocked(service.listMembers);
    list.mockResolvedValueOnce({ ok: false });
    let finishList: () => void = () => {};
    list.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishList = () =>
            resolve({
              ok: true,
              value: [
                {
                  email: 'member@example.test',
                  role: 'team',
                  created_at: '2026-01-01',
                },
              ],
            });
        }),
    );
    const { rerender } = render(<PortalFixture service={service} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      translations.en.team.loadMembersError,
    );
    expect(
      screen.getByRole('button', { name: 'Add team member' }),
    ).toBeDisabled();
    rerender(<PortalFixture service={service} language="af" />);
    const retry = screen.getByRole('button', { name: 'Probeer weer' });
    fireEvent.click(retry);
    expect(retry).toBeDisabled();
    expect(
      screen.getByRole('heading', { name: translations.af.team.membersTitle }),
    ).toHaveFocus();
    expect(list).toHaveBeenCalledTimes(2);
    finishList();
    expect(await screen.findByText('member@example.test')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Probeer weer' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: translations.af.team.addMemberButton,
      }),
    ).toBeEnabled();
    expect(addTeamMember).not.toHaveBeenCalled();
  });

  it('retains stale rows and add confirmation while retrying a failed post-add list refresh', async () => {
    const { service, addTeamMember } = createService('admin', {
      email: 'admin@example.test',
    });
    const member = {
      email: 'existing@example.test',
      role: 'team' as const,
      created_at: '2026-01-01',
    };
    const list = vi.mocked(service.listMembers);
    list.mockResolvedValueOnce({ ok: true, value: [member] });
    list.mockResolvedValueOnce({ ok: false });
    list.mockRejectedValueOnce(new Error('synthetic network failure'));
    list.mockResolvedValueOnce({
      ok: true,
      value: [member, { ...member, email: 'new@example.test' }],
    });
    render(<PortalFixture service={service} />);
    const remove = await screen.findByRole('button', {
      name: 'Remove access: existing@example.test',
    });
    const add = screen.getByRole('button', { name: 'Add team member' });
    const input = screen.getByLabelText('Team member email');
    fireEvent.change(input, { target: { value: 'new@example.test' } });
    fireEvent.click(add);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      translations.en.team.loadMembersError,
    );
    expect(screen.getByText('existing@example.test')).toBeInTheDocument();
    expect(remove).toBeDisabled();
    expect(add).toBeDisabled();
    expect(input).toHaveAttribute('readonly');
    const retry = screen.getByRole('button', { name: 'Try again' });
    fireEvent.click(retry);
    await waitFor(() => expect(retry).toBeEnabled());
    expect(screen.getByRole('alert')).toHaveTextContent(
      translations.en.team.loadMembersError,
    );
    expect(screen.getByText('existing@example.test')).toBeInTheDocument();
    expect(remove).toBeDisabled();
    fireEvent.click(retry);
    expect(await screen.findByText('new@example.test')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(remove).toBeEnabled();
    expect(add).toBeEnabled();
    expect(screen.getByRole('status')).toHaveTextContent(
      translations.en.team.addMemberSuccess,
    );
    expect(addTeamMember).toHaveBeenCalledOnce();
    expect(list).toHaveBeenCalledTimes(4);
  });
  it.each(['en', 'af'] as const)(
    'rejects an unrecognised team role and recovers after retry (%s)',
    async (language) => {
      const { service, addTeamMember } = createService('admin', {
        email: 'admin@example.test',
      });
      const copy = translations[language].team;
      const list = vi.mocked(service.listMembers);
      const member = {
        email: 'member@example.test',
        role: 'team' as const,
        created_at: '2026-01-01',
      };
      list.mockResolvedValueOnce({
        ok: true,
        value: [{ ...member, role: 'unknown' }] as unknown as TeamMember[],
      });
      list.mockResolvedValueOnce({ ok: true, value: [member] });
      render(<PortalFixture service={service} language={language} />);
      expect(await screen.findByRole('alert')).toHaveTextContent(
        copy.loadMembersError,
      );
      expect(screen.queryByText(member.email)).not.toBeInTheDocument();
      const add = screen.getByRole('button', { name: copy.addMemberButton });
      expect(add).toBeDisabled();
      fireEvent.click(
        screen.getByRole('button', { name: copy.retryMembersButton }),
      );
      expect(await screen.findByText(member.email)).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(add).toBeEnabled();
      expect(addTeamMember).not.toHaveBeenCalled();
      expect(list).toHaveBeenCalledTimes(2);
    },
  );

  it('preserves the last good list and confirmed addition when a refresh has duplicate records', async () => {
    const { service, addTeamMember } = createService('admin', {
      email: 'admin@example.test',
    });
    const oldMember = {
      email: 'existing@example.test',
      role: 'team' as const,
      created_at: '2026-01-01',
    };
    const newMember = { ...oldMember, email: 'new@example.test' };
    const list = vi.mocked(service.listMembers);
    list.mockResolvedValueOnce({ ok: true, value: [oldMember] });
    list.mockResolvedValueOnce({ ok: true, value: [newMember, newMember] });
    list.mockResolvedValueOnce({ ok: true, value: [oldMember, newMember] });
    render(<PortalFixture service={service} />);
    const remove = await screen.findByRole('button', {
      name: 'Remove access: existing@example.test',
    });
    const add = screen.getByRole('button', { name: 'Add team member' });
    fireEvent.change(screen.getByLabelText('Team member email'), {
      target: { value: newMember.email },
    });
    fireEvent.click(add);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      translations.en.team.loadMembersError,
    );
    expect(screen.getByText(oldMember.email)).toBeInTheDocument();
    expect(screen.queryByText(newMember.email)).not.toBeInTheDocument();
    expect(remove).toBeDisabled();
    expect(add).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(
      translations.en.team.addMemberSuccess,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(newMember.email)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(add).toBeEnabled();
    expect(addTeamMember).toHaveBeenCalledOnce();
  });
});
