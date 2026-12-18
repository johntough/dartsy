import { describe, expect, it } from 'vitest';
import { MatchConfigRequestSchema, MatchStateSchema, ProfileUpdateSchema, UserMatchStateSchema, newPlayer } from '../src/match-state';
import { fixtureJson, fixtureText } from '../testing/fixtures';

/** Request parsing must be as lenient as Jackson was (D8), or every throw from the current UI would be a 400. */

describe('MatchStateSchema', () => {
  it("accepts the UI's update body: bestLeg null (from Infinity) becomes 0, aiLevel is dropped", () => {
    const parsed = MatchStateSchema.parse(JSON.parse(fixtureText('ui-update.json')));

    expect(parsed.initiatorUserMatchState.bestLeg).toBe(0);
    expect(parsed.challengedUserMatchState.bestLeg).toBe(0);
    expect(parsed).not.toHaveProperty('aiLevel');
  });

  it('writes keys back in the Java field order', () => {
    const parsed = MatchStateSchema.parse(fixtureJson('ui-update.json'));

    expect(Object.keys(parsed)).toEqual([
      'matchId',
      'matchStatus',
      'gameMode',
      'initialStartingScore',
      'totalLegs',
      'currentLegStarterPlayerSubject',
      'currentTurnPlayerSubject',
      'initiatorUserMatchState',
      'challengedUserMatchState',
      'legs',
    ]);
    expect(Object.keys(parsed.initiatorUserMatchState.scores[0]!)).toEqual([
      'userSubject',
      'roundIndex',
      'roundScore',
      'winningScore',
      'dartsAtDouble',
    ]);
  });

  it('reads missing or null legs (a UI from before the match history) as none', () => {
    const missing = fixtureJson('ui-update.json');
    delete missing.legs;
    const nulled = fixtureJson('ui-update.json');
    nulled.legs = null;

    expect(MatchStateSchema.parse(missing).legs).toEqual([]);
    expect(MatchStateSchema.parse(nulled).legs).toEqual([]);
  });

  it('reads legs as sent, in order, and rejects one that is not a leg', () => {
    const leg = { starter: 'challenged', winner: 'initiator', checkoutDarts: 2, initiator: [501], challenged: [0] };
    const json = fixtureJson('ui-update.json');
    json.legs = [leg, { ...leg, starter: 'initiator' }];

    expect(MatchStateSchema.parse(json).legs).toEqual([leg, { ...leg, starter: 'initiator' }]);
    for (const bad of [
      { ...leg, winner: 'bob' },
      { ...leg, checkoutDarts: 1.5 },
      { ...leg, initiator: ['60'] },
      { ...leg, challenged: undefined },
    ]) {
      json.legs = [bad];
      expect(MatchStateSchema.safeParse(json).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it('reads missing and null numbers and booleans as 0 and false, and missing strings as null', () => {
    const json = fixtureJson('ui-update.json');
    delete json.totalLegs;
    json.initiatorUserMatchState.highestCheckout = null;
    delete json.initiatorUserMatchState.location;
    json.initiatorUserMatchState.scores = [{ roundScore: 60 }];
    json.challengedUserMatchState.scores = null;

    const parsed = MatchStateSchema.parse(json);

    expect(parsed.totalLegs).toBe(0);
    expect(parsed.initiatorUserMatchState.highestCheckout).toBe(0);
    expect(parsed.initiatorUserMatchState.location).toBeNull();
    expect(parsed.initiatorUserMatchState.scores).toEqual([
      { userSubject: null, roundIndex: 0, roundScore: 60, winningScore: false, dartsAtDouble: 0 },
    ]);
    expect(parsed.challengedUserMatchState.scores).toEqual([]);
  });

  it.each([
    ['the removed AI game mode', (json: Record<string, any>) => (json.gameMode = 'AI')],
    ['the removed REMOTE game mode', (json: Record<string, any>) => (json.gameMode = 'REMOTE')],
    ['the removed REQUESTED status', (json: Record<string, any>) => (json.matchStatus = 'REQUESTED')],
    ['a missing gameMode', (json: Record<string, any>) => delete json.gameMode],
    ['a missing matchStatus', (json: Record<string, any>) => delete json.matchStatus],
    ['a missing player', (json: Record<string, any>) => delete json.challengedUserMatchState],
    ['a non-integer number', (json: Record<string, any>) => (json.initiatorUserMatchState.legsWon = 1.5)],
    ['a string for a number', (json: Record<string, any>) => (json.totalLegs = 'three')],
  ])('rejects %s', (_, change) => {
    const json = fixtureJson('ui-update.json');
    change(json);

    expect(MatchStateSchema.safeParse(json).success).toBe(false);
  });
});

describe('MatchConfigRequestSchema', () => {
  it("accepts the UI's configure body", () => {
    expect(MatchConfigRequestSchema.parse(fixtureJson('configure-request.json'))).toMatchObject({
      initiatorUserName: 'Alice',
      challengedUserSubject: 'user2_subject',
      gameMode: 'LOCAL',
      initialStartingScore: 501,
      totalLegs: 3,
    });
  });

  it('accepts a missing gameMode and an empty body, as Jackson did', () => {
    const json = fixtureJson('configure-request.json');
    delete json.gameMode;
    expect(MatchConfigRequestSchema.safeParse(json).success).toBe(true);
    expect(MatchConfigRequestSchema.parse({})).toMatchObject({ initiatorUserName: null, totalLegs: 0 });
  });

  it('drops the AILevel key that older UI builds sent, but rejects the AI game mode itself', () => {
    const json = fixtureJson('configure-request.json');
    json.AILevel = 3;
    expect(MatchConfigRequestSchema.parse(json)).not.toHaveProperty('AILevel');

    json.gameMode = 'AI';
    expect(MatchConfigRequestSchema.safeParse(json).success).toBe(false);
  });
});

describe('ProfileUpdateSchema', () => {
  it('keeps only name and location', () => {
    expect(
      ProfileUpdateSchema.parse({ name: 'New Name', location: 'GB', idpSubject: 'user-b', roles: ['ROLE_ADMIN'] }),
    ).toEqual({ name: 'New Name', location: 'GB' });
  });

  it('reads a missing field as null', () => {
    expect(ProfileUpdateSchema.parse({ name: 'New Name' })).toEqual({ name: 'New Name', location: null });
  });
});

describe('newPlayer', () => {
  it('starts with nothing scored: the same as a player with every total missing', () => {
    expect(newPlayer('alice', 'Alice', 'GB')).toEqual(UserMatchStateSchema.parse({ subject: 'alice', name: 'Alice', location: 'GB' }));
  });
});
