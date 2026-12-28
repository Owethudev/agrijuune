import type { TeamMember } from './team-auth';

// Match the team_members schema at the UI boundary. A successful transport
// does not guarantee that the list actually contains usable member records.
export function isTeamMemberList(value: unknown): value is TeamMember[] {
  if (!Array.isArray(value)) return false;

  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'object' || item === null) return false;
    const { email, role, created_at } = item as Record<string, unknown>;
    if (
      typeof email !== 'string' ||
      email !== email.trim().toLowerCase() ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      seen.has(email) ||
      (role !== 'admin' && role !== 'team') ||
      typeof created_at !== 'string' ||
      !Number.isFinite(Date.parse(created_at))
    ) {
      return false;
    }

    seen.add(email);
  }

  return true;
}
