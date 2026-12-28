import { describe, expect, it } from 'vitest';
import { isTeamMemberList } from './team-member-list';

const member = {
  email: 'member@example.test',
  role: 'team',
  created_at: '2026-12-01T10:00:00+00:00',
};

describe('team member response validation', () => {
  it('accepts empty and valid lists including both roles', () => {
    expect(isTeamMemberList([])).toBe(true);
    expect(
      isTeamMemberList([
        member,
        { ...member, email: 'admin@example.test', role: 'admin' },
      ]),
    ).toBe(true);
  });

  it.each([
    ['null list', null],
    ['non-array list', { data: [] }],
    ['null row', [null]],
    ['missing email', [{ role: 'team', created_at: member.created_at }]],
    ['invalid email', [{ ...member, email: 'not-an-email' }]],
    ['unnormalized email', [{ ...member, email: 'MEMBER@example.test' }]],
    ['unknown role', [{ ...member, role: 'unknown' }]],
    ['missing timestamp', [{ email: member.email, role: member.role }]],
    ['invalid timestamp', [{ ...member, created_at: 'not-a-date' }]],
    ['duplicate emails', [member, member]],
    ['mixed valid and invalid records', [member, null]],
  ])('rejects %s', (_label, value) => {
    expect(isTeamMemberList(value)).toBe(false);
  });
});
