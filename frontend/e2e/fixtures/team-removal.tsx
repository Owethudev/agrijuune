import { createRoot } from 'react-dom/client';
import { App } from '../../src/app/App';
import type { TeamAuthService, TeamMember } from '../../src/auth/team-auth';
import '../../src/styles/tokens.css';

// This Vite dev-server fixture uses in-memory records only. It is not a
// production build entry point and never contacts Supabase.
const session = { email: 'admin@example.test' };
let members: TeamMember[] = ['first@example.test', 'second@example.test'].map(
  (email) => ({ email, role: 'team', created_at: '2026-01-01' }),
);
const service: TeamAuthService = {
  getSession: async () => ({ ok: true, value: session }),
  onAuthStateChange: () => () => {},
  signIn: async () => ({ ok: false }),
  signOut: async () => ({ ok: true, value: null }),
  requestPasswordReset: async () => ({ ok: false }),
  updatePassword: async () => ({ ok: false }),
  getRole: async () => ({ ok: true, value: 'admin' }),
  listMembers: async () => ({ ok: true, value: [...members] }),
  addTeamMember: async (email) => {
    // Hold the synthetic request briefly so Chromium renders the pending state.
    await new Promise((resolve) => window.setTimeout(resolve, 400));
    if (members.some((member) => member.email === email)) {
      return { ok: false, code: '23505' };
    }
    members = [...members, { email, role: 'team', created_at: '2026-01-01' }];
    return { ok: true, value: null };
  },
  removeTeamMember: async (email) => {
    members = members.filter((member) => member.email !== email);
    return { ok: true, value: null };
  },
};
window.history.replaceState(null, '', '/team');
createRoot(document.getElementById('root')!).render(
  <App teamAuthService={service} />,
);
