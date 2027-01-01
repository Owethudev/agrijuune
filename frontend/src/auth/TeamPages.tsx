import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type RefCallback,
  type RefObject,
} from 'react';
import type { TeamCopy } from '../content/translations';
import { isTeamAuthCallbackUrl } from '../routing/routes';
import { initialTeamAuthCallback } from './team-auth-callback';
import type { TeamMember } from './team-auth';
import { isTeamMemberList } from './team-member-list';
import { useTeamAuth } from './team-auth-context';
import './TeamPages.css';

type TeamPageProps = {
  copy: TeamCopy;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onAuthenticated: () => void;
};

type SignInMode = 'sign-in' | 'request-password' | 'set-password';
type SignInError =
  | 'authError'
  | 'notConfigured'
  | 'passwordMinimumLength'
  | 'passwordMismatch'
  | 'passwordResetRequestError'
  | 'passwordUpdateError'
  | 'passwordUpdateLinkExpired';
type SignInNotice = 'passwordResetRequestSuccess' | 'passwordUpdateSuccess';
type MemberError =
  | 'loadMembersError'
  | 'addMemberError'
  | 'memberExistsError'
  | 'removeMemberError';

function getInitialSignInMode(): SignInMode {
  return initialTeamAuthCallback || isTeamAuthCallbackUrl(window.location)
    ? 'set-password'
    : 'sign-in';
}

function getAuthError(copy: TeamCopy, error?: string) {
  if (error === 'access-denied') {
    return copy.accessDenied;
  }

  if (error === 'access-check') {
    return copy.accessCheckError;
  }

  if (error === 'sign-out') {
    return copy.signOutError;
  }

  return copy.authError;
}

// Capture focus just before React removes a session-dependent control.
// Do not move focus during ordinary background refreshes or if the visitor
// has already moved elsewhere.
function useSessionControlFocus(
  headingRef: RefObject<HTMLHeadingElement | null>,
) {
  const lostFocus = useRef(false);
  const captureControl = useCallback<RefCallback<HTMLElement>>((node) => {
    if (!node) return;
    return () => {
      if (node.contains(document.activeElement)) lostFocus.current = true;
    };
  }, []);

  useLayoutEffect(() => {
    if (!lostFocus.current) return;
    lostFocus.current = false;
    if (document.activeElement === document.body) {
      headingRef.current?.focus({ preventScroll: true });
    }
  });

  return captureControl;
}

export function TeamSignInPage({
  copy,
  headingRef,
  onAuthenticated,
}: TeamPageProps) {
  const {
    service,
    signIn,
    signOut,
    signingOut: sessionSigningOut,
    state,
  } = useTeamAuth();
  const captureControl = useSessionControlFocus(headingRef);
  const [mode, setMode] = useState<SignInMode>(getInitialSignInMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // Claim the form operation synchronously, before React disables the controls.
  const submissionInFlight = useRef(false);
  const [formError, setFormError] = useState<SignInError | null>(null);
  const [notice, setNotice] = useState<SignInNotice | null>(null);
  const previousMode = useRef(mode);
  const focusRequestedForModeChange = useRef(false);
  const [signingOut, setSigningOut] = useState(false);
  const pendingSignOut = signingOut || sessionSigningOut;
  const signOutInFlight = useRef(false);
  const signOutFocusOrigin = useRef<HTMLHeadingElement | null>(null);
  const activeSignInPage = useRef(false);
  const signOutFailed =
    state.status === 'error' && state.message === 'sign-out';
  const authenticatedEmail =
    state.status === 'authenticated' ? state.email : null;
  const [recoveryEmail, setRecoveryEmail] = useState<string | null>(null);
  const recoveryRevision = useRef(0);

  // Bind recovery to the first verified account that owns this form. A
  // different or ended session must not inherit its password draft or receipt.
  // Adjust during render so an obsolete form never reaches the screen.
  if (mode === 'set-password' && !recoveryEmail && authenticatedEmail) {
    setRecoveryEmail(authenticatedEmail);
  } else if (recoveryEmail && recoveryEmail !== authenticatedEmail) {
    setRecoveryEmail(null);
    if (mode === 'set-password') setMode('sign-in');
    setPassword('');
    setConfirmPassword('');
    setFormError(null);
    setNotice(null);
  }

  useLayoutEffect(() => {
    recoveryRevision.current++;
  }, [mode, authenticatedEmail, service]);

  useLayoutEffect(() => {
    activeSignInPage.current = true;
    return () => {
      activeSignInPage.current = false;
    };
  }, []);

  useLayoutEffect(() => {
    if (!pendingSignOut && signOutFocusOrigin.current) {
      const origin = signOutFocusOrigin.current;
      signOutFocusOrigin.current = null;
      // Keep a visitor's later keyboard position. Only restore the heading
      // if focus is still there, or its original element disappeared.
      if (
        document.activeElement === origin ||
        document.activeElement === document.body
      ) {
        headingRef.current?.focus();
      }
    }
  }, [headingRef, pendingSignOut, state.status]);

  async function handleSignOutRetry() {
    if (
      submitting ||
      submissionInFlight.current ||
      pendingSignOut ||
      signOutInFlight.current ||
      !signOutFailed
    )
      return;

    signOutInFlight.current = true;
    signOutFocusOrigin.current = headingRef.current;
    headingRef.current?.focus();
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      signOutInFlight.current = false;
      setSigningOut(false);
    }
  }

  useEffect(() => {
    if (previousMode.current !== mode) {
      previousMode.current = mode;
      // Explicit form transitions focus the heading. Background session
      // changes instead let captureControl restore focus only if it was lost.
      if (focusRequestedForModeChange.current) headingRef.current?.focus();
      focusRequestedForModeChange.current = false;
    }
  }, [headingRef, mode]);

  function changeMode(nextMode: SignInMode) {
    if (submissionInFlight.current || pendingSignOut || signOutInFlight.current)
      return;
    setPassword('');
    setConfirmPassword('');
    setFormError(null);
    setNotice(null);
    focusRequestedForModeChange.current = true;
    setMode(nextMode);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      submitting ||
      submissionInFlight.current ||
      pendingSignOut ||
      signOutInFlight.current
    )
      return;
    submissionInFlight.current = true;
    setSubmitting(true);
    setFormError(null);
    setNotice(null);

    try {
      const authenticated = await signIn(email, password);
      // Authentication can finish after the visitor has chosen another page.
      // Keep the verified session, but do not override that navigation.
      if (authenticated && activeSignInPage.current) {
        setPassword('');
        onAuthenticated();
      }
    } catch {
      if (activeSignInPage.current) setFormError('authError');
    } finally {
      submissionInFlight.current = false;
      if (activeSignInPage.current) setSubmitting(false);
    }
  }

  async function handlePasswordReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      submitting ||
      submissionInFlight.current ||
      pendingSignOut ||
      signOutInFlight.current
    )
      return;

    if (!service) {
      setFormError('notConfigured');
      return;
    }

    submissionInFlight.current = true;
    setSubmitting(true);
    setFormError(null);
    setNotice(null);

    try {
      const result = await service.requestPasswordReset(
        email.trim().toLowerCase(),
      );

      if (!result.ok) {
        setFormError('passwordResetRequestError');
        return;
      }

      setNotice('passwordResetRequestSuccess');
    } catch {
      setFormError('passwordResetRequestError');
    } finally {
      submissionInFlight.current = false;
      setSubmitting(false);
    }
  }

  async function handlePasswordUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      submitting ||
      submissionInFlight.current ||
      pendingSignOut ||
      signOutInFlight.current
    )
      return;

    if (!service || state.status !== 'authenticated') {
      setFormError('passwordUpdateLinkExpired');
      return;
    }

    if (password.length < 12) {
      setFormError('passwordMinimumLength');
      return;
    }

    if (password !== confirmPassword) {
      setFormError('passwordMismatch');
      return;
    }

    submissionInFlight.current = true;
    setSubmitting(true);
    setFormError(null);
    setNotice(null);

    const revision = recoveryRevision.current;
    const isCurrent = () =>
      activeSignInPage.current && recoveryRevision.current === revision;

    try {
      const result = await service.updatePassword(password);

      if (!isCurrent()) return;

      if (!result.ok) {
        setFormError('passwordUpdateError');
        return;
      }

      setPassword('');
      setConfirmPassword('');
      focusRequestedForModeChange.current = true;
      setMode('sign-in');
      setNotice('passwordUpdateSuccess');
    } catch {
      if (isCurrent()) setFormError('passwordUpdateError');
    } finally {
      submissionInFlight.current = false;
      if (activeSignInPage.current) setSubmitting(false);
    }
  }

  const authError =
    state.status === 'unconfigured'
      ? copy.notConfigured
      : state.status === 'error' || state.status === 'signed-out'
        ? state.message
          ? getAuthError(copy, state.message)
          : null
        : null;
  const error = formError
    ? copy[formError]
    : mode !== 'set-password'
      ? authError
      : null;
  const title =
    mode === 'request-password'
      ? copy.passwordResetTitle
      : mode === 'set-password'
        ? copy.passwordUpdateTitle
        : copy.signInTitle;
  const description =
    mode === 'request-password'
      ? copy.passwordResetDescription
      : mode === 'set-password'
        ? copy.passwordUpdateDescription
        : copy.signInDescription;

  return (
    <section className="team-page container">
      <div className="card team-card">
        <p className="page-eyebrow">Agrijuune</p>
        <h1 ref={headingRef} tabIndex={-1}>
          {title}
        </h1>
        <p className="page-description">{description}</p>

        {mode === 'sign-in' && state.status === 'loading' && (
          <p role="status" className="team-message">
            {copy.checkingSession}
          </p>
        )}

        {error && (
          <p role="alert" className="team-message team-message--error">
            {error}
          </p>
        )}

        {notice && (
          <p role="status" className="team-message">
            {copy[notice]}
          </p>
        )}

        {mode === 'request-password' ? (
          <form className="team-form" onSubmit={handlePasswordReset}>
            <label htmlFor="team-reset-email">{copy.emailLabel}</label>
            <input
              id="team-reset-email"
              autoComplete="email"
              type="email"
              required
              readOnly={submitting || pendingSignOut}
              value={email}
              onChange={(event) => {
                setEmail(event.currentTarget.value);
                setFormError(null);
                setNotice(null);
              }}
            />
            <button
              className="button button--primary"
              type="submit"
              disabled={
                submitting || pendingSignOut || state.status === 'unconfigured'
              }
            >
              {submitting ? copy.passwordResetSending : copy.passwordResetSend}
            </button>
            <button
              className="button button--secondary"
              type="button"
              disabled={submitting || pendingSignOut}
              onClick={() => changeMode('sign-in')}
            >
              {copy.backToSignIn}
            </button>
          </form>
        ) : mode === 'set-password' ? (
          state.status === 'authenticated' ? (
            <form
              ref={captureControl}
              className="team-form"
              onSubmit={handlePasswordUpdate}
            >
              <label htmlFor="team-new-password">{copy.passwordLabel}</label>
              <input
                id="team-new-password"
                autoComplete="new-password"
                type="password"
                minLength={12}
                required
                readOnly={submitting || pendingSignOut}
                value={password}
                onChange={(event) => setPassword(event.currentTarget.value)}
              />
              <label htmlFor="team-confirm-password">
                {copy.confirmPasswordLabel}
              </label>
              <input
                id="team-confirm-password"
                autoComplete="new-password"
                type="password"
                minLength={12}
                required
                readOnly={submitting || pendingSignOut}
                value={confirmPassword}
                onChange={(event) =>
                  setConfirmPassword(event.currentTarget.value)
                }
              />
              <button
                className="button button--primary"
                type="submit"
                disabled={submitting || pendingSignOut}
              >
                {submitting ? copy.passwordUpdating : copy.passwordUpdateButton}
              </button>
            </form>
          ) : state.status === 'loading' ? (
            <p role="status" className="team-message">
              {copy.checkingSession}
            </p>
          ) : (
            <>
              <p role="alert" className="team-message team-message--error">
                {state.status === 'unconfigured'
                  ? copy.notConfigured
                  : (authError ?? copy.passwordUpdateLinkExpired)}
              </p>
              <button
                className="button button--secondary"
                type="button"
                ref={captureControl}
                onClick={() => changeMode('request-password')}
                disabled={
                  submitting ||
                  pendingSignOut ||
                  state.status === 'unconfigured'
                }
              >
                {copy.passwordResetLink}
              </button>
            </>
          )
        ) : state.status === 'authenticated' ? (
          <button
            ref={captureControl}
            className="button button--primary"
            type="button"
            onClick={onAuthenticated}
          >
            {copy.portalLinkLabel}
          </button>
        ) : (
          <>
            <form
              ref={captureControl}
              className="team-form"
              onSubmit={handleSubmit}
            >
              <label htmlFor="team-email">{copy.emailLabel}</label>
              <input
                id="team-email"
                autoComplete="username"
                type="email"
                required
                readOnly={submitting || pendingSignOut}
                value={email}
                onChange={(event) => setEmail(event.currentTarget.value)}
              />

              <label htmlFor="team-password">{copy.passwordLabel}</label>
              <input
                id="team-password"
                autoComplete="current-password"
                type="password"
                required
                readOnly={submitting || pendingSignOut}
                value={password}
                onChange={(event) => setPassword(event.currentTarget.value)}
              />

              <button
                className="button button--primary"
                type="submit"
                disabled={
                  submitting ||
                  pendingSignOut ||
                  state.status === 'loading' ||
                  state.status === 'unconfigured'
                }
              >
                {submitting ? copy.signingIn : copy.signInButton}
              </button>
            </form>
            {(signOutFailed || pendingSignOut) && (
              <button
                className="button button--secondary"
                type="button"
                disabled={submitting || pendingSignOut}
                ref={captureControl}
                onClick={() => void handleSignOutRetry()}
              >
                {pendingSignOut ? copy.signingOut : copy.signOutButton}
              </button>
            )}
            {state.status !== 'unconfigured' && (
              <button
                className="button button--secondary"
                type="button"
                disabled={submitting || pendingSignOut}
                ref={captureControl}
                onClick={() => changeMode('request-password')}
              >
                {copy.passwordResetLink}
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function TeamMembers({
  copy,
  sectionRef,
}: {
  copy: TeamCopy;
  sectionRef: RefCallback<HTMLElement>;
}) {
  const { service } = useTeamAuth();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<MemberError | null>(null);
  const [notice, setNotice] = useState<'addMemberSuccess' | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Do not wait for React to render disabled controls before claiming an operation.
  const operationInFlight = useRef(false);
  const busy = loading || submitting;
  const listUnavailable = error === 'loadMembersError';
  const changesLocked = busy || listUnavailable;
  const membersHeading = useRef<HTMLHeadingElement>(null);
  const memberEmailRef = useRef<HTMLInputElement>(null);
  const addMemberButtonRef = useRef<HTMLButtonElement>(null);
  const focusEmailOnAdd = useRef(false);

  useLayoutEffect(() => {
    if (!submitting || !focusEmailOnAdd.current) return;
    focusEmailOnAdd.current = false;
    // The browser may blur a newly disabled submit button. Keep focus in the
    // form after the email input becomes read-only, without stealing focus
    // from a user who already moved elsewhere.
    if (
      document.activeElement === addMemberButtonRef.current ||
      document.activeElement === document.body
    ) {
      memberEmailRef.current?.focus({ preventScroll: true });
    }
  }, [submitting]);
  // A completed request may outlive this admin view (for example after sign-out).
  // Never start another member request from a view that is no longer mounted.
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function loadMembers() {
      if (!service) {
        setLoading(false);
        setError('loadMembersError');
        return;
      }

      try {
        const result = await service.listMembers();

        if (!active) {
          return;
        }

        if (result.ok && isTeamMemberList(result.value)) {
          setMembers(result.value);
          setError(null);
        } else {
          setError('loadMembersError');
        }
      } catch {
        if (active) {
          setError('loadMembersError');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadMembers();

    return () => {
      active = false;
    };
  }, [service]);

  async function refreshMembers() {
    if (!mounted.current) return;
    if (!service) {
      setError('loadMembersError');
      return;
    }

    try {
      const result = await service.listMembers();

      if (!mounted.current) return;
      if (result.ok && isTeamMemberList(result.value)) {
        setMembers(result.value);
        setError(null);
      } else {
        setError('loadMembersError');
      }
    } catch {
      if (mounted.current) setError('loadMembersError');
    }
  }

  async function handleRetryMembers() {
    if (busy || !listUnavailable || operationInFlight.current) return;

    operationInFlight.current = true;
    membersHeading.current?.focus();
    setSubmitting(true);
    try {
      await refreshMembers();
    } finally {
      operationInFlight.current = false;
      if (mounted.current) setSubmitting(false);
    }
  }

  async function handleAddMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (changesLocked || operationInFlight.current) return;

    if (!service) {
      setError('addMemberError');
      return;
    }

    operationInFlight.current = true;
    focusEmailOnAdd.current =
      document.activeElement === addMemberButtonRef.current;
    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      const result = await service.addTeamMember(email.trim().toLowerCase());

      if (!mounted.current) return;
      if (!result.ok) {
        setError(
          result.code === '23505' ? 'memberExistsError' : 'addMemberError',
        );
        return;
      }

      setEmail('');
      setNotice('addMemberSuccess');
      await refreshMembers();
    } catch {
      if (mounted.current) setError('addMemberError');
    } finally {
      focusEmailOnAdd.current = false;
      operationInFlight.current = false;
      if (mounted.current) setSubmitting(false);
    }
  }

  async function handleRemoveMember(memberEmail: string) {
    if (
      changesLocked ||
      operationInFlight.current ||
      !service ||
      !window.confirm(copy.removeMemberConfirmation(memberEmail))
    ) {
      return;
    }

    operationInFlight.current = true;
    // The removal control may disappear when the refreshed list arrives.
    membersHeading.current?.focus();
    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      const result = await service.removeTeamMember(memberEmail);

      if (!mounted.current) return;
      if (!result.ok) {
        setError('removeMemberError');
        return;
      }

      setNotice(null);
      await refreshMembers();
    } catch {
      if (mounted.current) setError('removeMemberError');
    } finally {
      operationInFlight.current = false;
      if (mounted.current) setSubmitting(false);
    }
  }

  return (
    <section
      ref={sectionRef}
      className="team-members"
      aria-labelledby="team-members-heading"
    >
      <h2 id="team-members-heading" ref={membersHeading} tabIndex={-1}>
        {copy.membersTitle}
      </h2>
      <p>{copy.membersDescription}</p>
      <p className="team-invitation-note">{copy.invitationInstructions}</p>

      <form className="team-form team-form--inline" onSubmit={handleAddMember}>
        <label htmlFor="new-team-member">{copy.memberEmailLabel}</label>
        <input
          id="new-team-member"
          ref={memberEmailRef}
          autoComplete="email"
          type="email"
          required
          readOnly={changesLocked}
          value={email}
          onChange={(event) => setEmail(event.currentTarget.value)}
        />
        <button
          className="button button--primary"
          type="submit"
          ref={addMemberButtonRef}
          disabled={changesLocked}
        >
          {copy.addMemberButton}
        </button>
      </form>

      {error && (
        <p role="alert" className="team-message team-message--error">
          {copy[error]}
        </p>
      )}
      {listUnavailable && (
        <button
          className="button button--secondary"
          type="button"
          disabled={busy}
          aria-busy={submitting}
          onClick={() => void handleRetryMembers()}
        >
          {submitting ? copy.checkingSession : copy.retryMembersButton}
        </button>
      )}
      {notice && (
        <p role="status" className="team-message">
          {copy[notice]}
        </p>
      )}
      {loading ? (
        <p role="status">{copy.checkingSession}</p>
      ) : (
        <ul className="team-member-list">
          {members.map((member) => (
            <li key={member.email}>
              <span>
                <strong>{member.email}</strong>
                <span className="team-role">
                  {member.role === 'admin' ? copy.adminRole : copy.teamRole}
                </span>
              </span>
              {member.role === 'team' && (
                <button
                  className="button button--secondary"
                  type="button"
                  disabled={changesLocked}
                  aria-label={`${copy.removeMemberButton}: ${member.email}`}
                  onClick={() => void handleRemoveMember(member.email)}
                >
                  {copy.removeMemberButton}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function TeamPortalPage({
  copy,
  headingRef,
  onSignIn,
}: Omit<TeamPageProps, 'onAuthenticated'> & { onSignIn: () => void }) {
  const { signOut, signingOut: sessionSigningOut, state } = useTeamAuth();
  const captureControl = useSessionControlFocus(headingRef);
  const [signingOut, setSigningOut] = useState(false);
  const pendingSignOut = signingOut || sessionSigningOut;
  const signOutInFlight = useRef(false);
  const signOutFocusOrigin = useRef<HTMLHeadingElement | null>(null);

  useLayoutEffect(() => {
    if (!pendingSignOut && signOutFocusOrigin.current) {
      const origin = signOutFocusOrigin.current;
      signOutFocusOrigin.current = null;
      // Keep a visitor's later keyboard position. Only restore the heading
      // if focus is still there, or its original element disappeared.
      if (
        document.activeElement === origin ||
        document.activeElement === document.body
      ) {
        headingRef.current?.focus();
      }
    }
  }, [headingRef, pendingSignOut, state.status]);

  async function handleSignOut() {
    if (pendingSignOut || signOutInFlight.current) return;

    signOutInFlight.current = true;
    signOutFocusOrigin.current = headingRef.current;
    headingRef.current?.focus();
    setSigningOut(true);

    try {
      await signOut();
    } finally {
      signOutInFlight.current = false;
      setSigningOut(false);
    }
  }

  const signOutButton = (
    <button
      key="sign-out"
      ref={captureControl}
      className="button button--secondary team-sign-out"
      type="button"
      disabled={pendingSignOut}
      onClick={() => void handleSignOut()}
    >
      {pendingSignOut ? copy.signingOut : copy.signOutButton}
    </button>
  );

  if (state.status !== 'authenticated') {
    const message =
      state.status === 'unconfigured'
        ? copy.notConfigured
        : state.status === 'loading'
          ? copy.checkingSession
          : state.status === 'signed-out' || state.status === 'error'
            ? state.status === 'signed-out' && !state.message
              ? copy.signInDescription
              : getAuthError(copy, state.message)
            : copy.accessDenied;

    return (
      <section className="team-page container">
        <div className="card team-card">
          <h1 key="portal-heading" ref={headingRef} tabIndex={-1}>
            {copy.portalTitle}
          </h1>
          <p role="status" className="team-message">
            {message}
          </p>
          {(state.status === 'signed-out' ||
            state.status === 'unconfigured' ||
            (state.status === 'error' && state.message === 'access-check')) && (
            <button
              key="sign-in"
              ref={captureControl}
              className="button button--primary"
              type="button"
              disabled={pendingSignOut}
              onClick={onSignIn}
            >
              {copy.signInButton}
            </button>
          )}
          {state.status === 'error' &&
            state.message === 'sign-out' &&
            signOutButton}
        </div>
      </section>
    );
  }

  return (
    <section className="team-page container">
      <div className="card team-card team-card--wide">
        <p className="page-eyebrow">
          {state.role === 'admin' ? copy.adminRole : copy.teamRole}
        </p>
        <h1 key="portal-heading" ref={headingRef} tabIndex={-1}>
          {copy.portalTitle}
        </h1>
        <p className="page-description">{copy.portalDescription}</p>
        {state.role === 'admin' ? (
          <TeamMembers
            key={state.email}
            copy={copy}
            sectionRef={captureControl}
          />
        ) : (
          <p className="team-message">{copy.teamRole}</p>
        )}
        {signOutButton}
      </div>
    </section>
  );
}
