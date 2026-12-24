// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { translations } from '../content/translations';
import {
  TeamAuthProvider,
  type TeamAuthService,
  type TeamRole,
} from './team-auth';
import { TeamPortalPage, TeamSignInPage } from './TeamPages';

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
}: {
  service: TeamAuthService;
  onAuthenticated: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  return (
    <TeamAuthProvider service={service}>
      <TeamSignInPage
        copy={translations.en.team}
        headingRef={headingRef}
        onAuthenticated={onAuthenticated}
      />
    </TeamAuthProvider>
  );
}

function PortalFixture({ service }: { service: TeamAuthService }) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  return (
    <TeamAuthProvider service={service}>
      <TeamPortalPage
        copy={translations.en.team}
        headingRef={headingRef}
        onSignIn={() => {}}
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

describe('team access pages', () => {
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

  it('waits for the initial team list before accepting membership changes', async () => {
    const { service, addTeamMember } = createService('admin', {
      email: 'admin@example.test',
    });
    let finishList: () => void = () => {};
    service.listMembers = vi.fn<TeamAuthService['listMembers']>(
      () =>
        new Promise((resolve) => {
          finishList = () => resolve({ ok: true, value: [] });
        }),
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
      name: 'Remove access',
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
      const [first, second] = await screen.findAllByRole('button', {
        name: 'Remove access',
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
});
