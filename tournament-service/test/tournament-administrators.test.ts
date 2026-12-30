import { describe, expect, it } from 'vitest';
import { hashSecret } from '@dartsy/shared/secrets';
import { administratorFor, manageView, newInvitationCode, parseInvitationCode, runs, usableInvitation } from '../src/tournament-administrators';
import { storedTournament, tournamentId } from './fakes';

const BEN = { adminId: 'a1', subject: 'ben', name: 'Ben' };
const INVITATION = { invitationId: 'i1', codeHash: 'hash', createdAt: '2026-12-01T00:00:00.000Z', expiresAt: '2026-12-08T00:00:00.000Z' };

describe('who runs a tournament', () => {
  const helped = storedTournament({ administrators: [BEN], invitations: [INVITATION] });

  it('is its creator and those they have invited', () => {
    expect(['alice', 'ben', 'zoe'].map((subject) => runs(helped, subject))).toEqual([true, true, false]);
    expect(runs(storedTournament(), 'ben')).toBe(false);
    expect(administratorFor(helped, 'ben')).toEqual(BEN);
    expect(administratorFor(helped, 'alice')).toBeUndefined();
  });

  it('is shown to them alone, never with a subject or a hash, and invitations to the creator alone', () => {
    const { codeHash: _, ...invitation } = INVITATION;
    const people = (you: number) =>
      [{ adminId: 'creator', name: 'Alice', isCreator: true }, { adminId: 'a1', name: 'Ben', isCreator: false }].map((one, n) => ({ ...one, isYou: n === you }));
    expect(manageView(helped, 'alice')).toEqual({ administrators: people(0), invitations: [invitation] });
    expect(manageView(helped, 'ben')).toEqual({ administrators: people(1), invitations: null });
    expect(manageView(helped, 'zoe')).toBeNull();
  });
});

describe('an invitation', () => {
  const ID = tournamentId(7);

  it("has a code that names its tournament and matches the hash that's kept", () => {
    const { code, codeHash } = newInvitationCode(ID);
    const { tournamentId: found, secret } = parseInvitationCode(code)!;
    expect([found, hashSecret(secret)]).toEqual([ID, codeHash]);
    expect(newInvitationCode(ID).code).not.toBe(code);
  });

  it.each(['', ID, `${ID}.`, `${ID}.${'a'.repeat(42)}`, `${ID}.${'a'.repeat(44)}`, `x${ID}.${'a'.repeat(43)}`, `${ID}.${'a'.repeat(42)}/`, `${ID}-${'a'.repeat(43)}`])(
    "isn't %j",
    (code) => expect(parseInvitationCode(code)).toBeUndefined(),
  );

  it('can be used with its own secret until it expires', () => {
    const invitation = { ...INVITATION, codeHash: hashSecret('mine') };
    const tournament = { invitations: [{ ...INVITATION, codeHash: hashSecret('other') }, invitation] };
    const at = (time: string, secret = 'mine') => usableInvitation(tournament, secret, new Date(time));
    expect(at('2026-12-07T23:59:59.999Z')).toBe(invitation);
    expect(at('2026-12-08T00:00:00.000Z')).toBeUndefined();
    expect(at('2026-12-02T00:00:00.000Z', 'wrong')).toBeUndefined();
    expect(usableInvitation({}, 'mine', new Date())).toBeUndefined();
  });
});
