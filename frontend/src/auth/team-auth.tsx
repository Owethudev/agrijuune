import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  createClient,
  type Session,
  type SupabaseClient,
} from '@supabase/supabase-js';
import { teamPaths } from '../routing/routes';
import './team-auth-callback';
import { TeamAuthContext } from './team-auth-context';

export type TeamRole = 'admin' | 'team';

export type TeamMember = {
  email: string;
  role: TeamRole;
  created_at: string;
};

type TeamDatabase = {
  public: {
    Tables: {
      team_members: {
        Row: TeamMember;
        Insert: {
          email: string;
          role: TeamRole;
          created_at?: string;
        };
        Update: Partial<{
          email: string;
          role: TeamRole;
          created_at: string;
        }>;
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: { [_ in never]: never };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};

type ServiceResult<T> = { ok: true; value: T } | { ok: false; code?: string };

export type TeamAuthSession = {
  email: string | null;
};

export type TeamAuthService = {
  getSession: () => Promise<ServiceResult<TeamAuthSession | null>>;
  onAuthStateChange: (
    listener: (session: TeamAuthSession | null) => void,
  ) => () => void;
  signIn: (
    email: string,
    password: string,
  ) => Promise<ServiceResult<TeamAuthSession>>;
  requestPasswordReset: (email: string) => Promise<ServiceResult<null>>;
  updatePassword: (password: string) => Promise<ServiceResult<null>>;
  signOut: () => Promise<ServiceResult<null>>;
  getRole: (email: string) => Promise<ServiceResult<TeamRole | null>>;
  listMembers: () => Promise<ServiceResult<TeamMember[]>>;
  addTeamMember: (email: string) => Promise<ServiceResult<null>>;
  removeTeamMember: (email: string) => Promise<ServiceResult<null>>;
};

function toTeamAuthSession(session: Session | null): TeamAuthSession | null {
  return session ? { email: session.user.email ?? null } : null;
}

function createSupabaseTeamAuthService(
  client: SupabaseClient<TeamDatabase>,
): TeamAuthService {
  return {
    async getSession() {
      const { data, error } = await client.auth.getSession();

      return error
        ? { ok: false }
        : { ok: true, value: toTeamAuthSession(data.session) };
    },
    onAuthStateChange(listener) {
      const {
        data: { subscription },
      } = client.auth.onAuthStateChange((_event, session) =>
        listener(toTeamAuthSession(session)),
      );

      return () => subscription.unsubscribe();
    },
    async signIn(email, password) {
      const { data, error } = await client.auth.signInWithPassword({
        email,
        password,
      });
      const session = toTeamAuthSession(data.session);

      return error || !session ? { ok: false } : { ok: true, value: session };
    },
    async requestPasswordReset(email) {
      const { error } = await client.auth.resetPasswordForEmail(email, {
        redirectTo: new URL(
          teamPaths.signIn,
          window.location.origin,
        ).toString(),
      });

      return error ? { ok: false } : { ok: true, value: null };
    },
    async updatePassword(password) {
      const { error } = await client.auth.updateUser({ password });

      return error ? { ok: false } : { ok: true, value: null };
    },
    async signOut() {
      const { error } = await client.auth.signOut();

      return error ? { ok: false } : { ok: true, value: null };
    },
    async getRole(email) {
      const { data, error } = await client
        .from('team_members')
        .select('role')
        .eq('email', email)
        .maybeSingle();

      if (error) {
        return { ok: false };
      }

      if (data?.role !== 'admin' && data?.role !== 'team') {
        return { ok: true, value: null };
      }

      return { ok: true, value: data.role };
    },
    async listMembers() {
      const { data, error } = await client
        .from('team_members')
        .select('email, role, created_at')
        .order('email');

      return error ? { ok: false } : { ok: true, value: data };
    },
    async addTeamMember(email) {
      const { error } = await client
        .from('team_members')
        .insert({ email, role: 'team' });

      return error
        ? { ok: false, code: error.code }
        : { ok: true, value: null };
    },
    async removeTeamMember(email) {
      const { error } = await client
        .from('team_members')
        .delete()
        .eq('email', email)
        .eq('role', 'team');

      return error ? { ok: false } : { ok: true, value: null };
    },
  };
}

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

const defaultTeamAuthService =
  supabaseUrl && supabaseAnonKey
    ? createSupabaseTeamAuthService(
        createClient<TeamDatabase>(supabaseUrl, supabaseAnonKey, {
          auth: {
            autoRefreshToken: true,
            detectSessionInUrl: true,
            persistSession: true,
          },
        }),
      )
    : null;

type AuthMessage =
  'access-check' | 'access-denied' | 'invalid-credentials' | 'sign-out';

export type TeamAuthState =
  | { status: 'loading' }
  | { status: 'unconfigured' }
  | { status: 'signed-out'; message?: AuthMessage }
  | { status: 'error'; message: AuthMessage }
  | { status: 'authenticated'; email: string; role: TeamRole };

type SignOutFailureState = Extract<
  TeamAuthState,
  { status: 'signed-out' | 'error' }
>;

async function signOutWithFallback(
  service: TeamAuthService,
  fallback: SignOutFailureState,
): Promise<SignOutFailureState> {
  try {
    const result = await service.signOut();
    return result.ok ? fallback : { status: 'error', message: 'sign-out' };
  } catch {
    return { status: 'error', message: 'sign-out' };
  }
}

export function TeamAuthProvider({
  children,
  service = defaultTeamAuthService,
}: {
  children: ReactNode;
  service?: TeamAuthService | null;
}) {
  const [state, setState] = useState<TeamAuthState>(() =>
    service ? { status: 'loading' } : { status: 'unconfigured' },
  );

  const [signingOut, setSigningOut] = useState(false);
  const signOutInFlight = useRef<Promise<boolean> | null>(null);
  // Explicit sign-in and the SDK session listener must share one ordering.
  // A late verification cannot restore a superseded account or sign it out.
  const authOrder = useRef({
    revision: 0,
    signInAttempt: 0,
    lastEventEmail: null as string | null,
  });

  useEffect(() => {
    const authService = service;
    if (!authService) {
      return;
    }

    const order = authOrder.current;
    let active = true;
    let pendingDenial: { revision: number } | null = null;
    const isCurrent = (expected: number) =>
      active && expected === order.revision;
    // Preserve an already verified view for same-account refreshes, but
    // never display the previous account's role during a new role check.
    const markChecking = (email: string) => {
      setState((previous) =>
        previous.status === 'authenticated' && previous.email === email
          ? previous
          : { status: 'loading' },
      );
    };

    async function resolveSession(
      authService: TeamAuthService,
      session: TeamAuthSession | null,
      expected: number,
    ) {
      if (!isCurrent(expected)) return;

      if (!session?.email) {
        setState({ status: 'signed-out' });
        return;
      }

      try {
        const email = session.email.trim().toLowerCase();
        markChecking(email);
        const result = await authService.getRole(email);

        if (!isCurrent(expected)) return;

        if (!result.ok) {
          setState({ status: 'error', message: 'access-check' });
          return;
        }

        if (!result.value) {
          const denial = { revision: expected };
          pendingDenial = denial;
          const nextState = await signOutWithFallback(authService, {
            status: 'signed-out',
            message: 'access-denied',
          });
          // The SDK may emit SIGNED_OUT before its sign-out promise resolves.
          // Preserve that operation's message, but not after another account
          // has arrived in the meantime.
          if (pendingDenial === denial && isCurrent(denial.revision)) {
            pendingDenial = null;
            setState(nextState);
          }
          return;
        }

        setState({ status: 'authenticated', email, role: result.value });
      } catch {
        if (isCurrent(expected)) {
          setState({ status: 'error', message: 'access-check' });
        }
      }
    }

    const initialRevision = order.revision;
    const unsubscribe = authService.onAuthStateChange((session) => {
      if (!active) return;
      const expected = ++order.revision;
      order.lastEventEmail = session?.email?.trim().toLowerCase() ?? null;
      if (!session?.email) {
        if (pendingDenial?.revision === expected - 1) {
          pendingDenial.revision = expected;
        }
        setState({ status: 'signed-out' });
        return;
      }

      pendingDenial = null;
      markChecking(session.email.trim().toLowerCase());

      // Defer the Supabase query outside its synchronous auth callback.
      void Promise.resolve().then(() =>
        resolveSession(authService, session, expected),
      );
    });

    void authService
      .getSession()
      .then((result) => {
        if (!isCurrent(initialRevision)) return;

        if (result.ok) {
          return resolveSession(authService, result.value, initialRevision);
        }

        setState({ status: 'error', message: 'access-check' });
        return undefined;
      })
      .catch(() => {
        if (isCurrent(initialRevision)) {
          setState({ status: 'error', message: 'access-check' });
        }
      });

    return () => {
      active = false;
      order.revision++;
      order.signInAttempt++;
      unsubscribe();
    };
  }, [service]);

  async function signIn(email: string, password: string) {
    if (!service) {
      setState({ status: 'unconfigured' });
      return false;
    }

    const order = authOrder.current;
    const attempt = ++order.signInAttempt;
    let expected = ++order.revision;
    const isLatestAttempt = () => attempt === order.signInAttempt;
    const isCurrent = () => isLatestAttempt() && expected === order.revision;

    async function failWithSignOut(fallback: SignOutFailureState) {
      if (!isCurrent() || !service) return false;
      const nextState = await signOutWithFallback(service, fallback);
      // The SDK may emit SIGNED_OUT during this request. Do not overwrite an
      // intervening account even if this fallback eventually completes.
      if (
        isLatestAttempt() &&
        (order.revision === expected ||
          (order.revision === expected + 1 && order.lastEventEmail === null))
      ) {
        setState(nextState);
      }
      return false;
    }

    setState({ status: 'loading' });

    try {
      const signInResult = await service.signIn(
        email.trim().toLowerCase(),
        password,
      );

      if (!isLatestAttempt()) return false;

      if (!signInResult.ok) {
        if (isCurrent())
          setState({ status: 'signed-out', message: 'invalid-credentials' });
        return false;
      }

      if (!signInResult.value.email) {
        return failWithSignOut({
          status: 'signed-out',
          message: 'invalid-credentials',
        });
      }

      const normalizedEmail = signInResult.value.email.trim().toLowerCase();
      // SIGNED_IN may be emitted before signInWithPassword resolves. Accept
      // that event for this account, not a later sign-out or different account.
      if (!isCurrent() && order.lastEventEmail !== normalizedEmail)
        return false;
      expected = ++order.revision;
      const roleResult = await service.getRole(normalizedEmail);

      if (!isCurrent()) return false;

      if (!roleResult.ok) {
        return failWithSignOut({ status: 'error', message: 'access-check' });
      }

      if (!roleResult.value) {
        return failWithSignOut({
          status: 'signed-out',
          message: 'access-denied',
        });
      }

      setState({
        status: 'authenticated',
        email: normalizedEmail,
        role: roleResult.value,
      });
      return true;
    } catch {
      return failWithSignOut({
        status: 'signed-out',
        message: 'invalid-credentials',
      });
    }
  }

  async function signOut() {
    if (signOutInFlight.current) return signOutInFlight.current;

    if (!service) {
      setState({ status: 'unconfigured' });
      return false;
    }

    // A deliberate sign-out supersedes pending sign-in checks. Its result
    // belongs only to this operation or its own immediate signed-out event.
    // A newer session or explicit sign-in must keep ownership of the view.
    const order = authOrder.current;
    const expected = ++order.revision;
    const attempt = ++order.signInAttempt;
    const isCurrent = () =>
      order.signInAttempt === attempt &&
      (order.revision === expected ||
        (order.revision === expected + 1 && order.lastEventEmail === null));

    setSigningOut(true);
    const request = (async () => {
      try {
        const result = await service.signOut();

        if (!isCurrent()) return false;

        if (result.ok) {
          setState({ status: 'signed-out' });
          return true;
        }

        setState({ status: 'error', message: 'sign-out' });
        return false;
      } catch {
        if (isCurrent()) setState({ status: 'error', message: 'sign-out' });
        return false;
      }
    })();

    signOutInFlight.current = request;
    try {
      return await request;
    } finally {
      signOutInFlight.current = null;
      setSigningOut(false);
    }
  }

  return (
    <TeamAuthContext.Provider
      value={{
        service,
        state: service ? state : { status: 'unconfigured' },
        signIn,
        signOut,
        signingOut,
      }}
    >
      {children}
    </TeamAuthContext.Provider>
  );
}
