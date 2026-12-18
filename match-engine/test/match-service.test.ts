import { beforeEach, describe, expect, it } from 'vitest';
import { HttpError } from '@dartsy/shared/http';
import { MatchService } from '../src/match-service';
import { MatchConfigRequestSchema, MatchStateSchema } from '@dartsy/shared/match-state';
import { FakeMatchRepository, FakePublisher, fixtureJson, playLegs, storedMatch } from './fakes';

let repository: FakeMatchRepository;
let publisher: FakePublisher;
let service: MatchService;

beforeEach(() => {
  repository = new FakeMatchRepository();
  publisher = new FakePublisher();
  service = new MatchService(repository, publisher, () => 'new-match-id');
});

/** The UI's update body for m1, parsed, with optional changes. */
function update(change: (json: Record<string, any>) => void = () => {}) {
  const json = fixtureJson('ui-update.json');
  change(json);
  return MatchStateSchema.parse(json);
}

async function expectStatus(promise: Promise<unknown>, statusCode: number): Promise<void> {
  await expect(promise).rejects.toBeInstanceOf(HttpError);
  await expect(promise).rejects.toMatchObject({ statusCode });
}

describe('configure', () => {
  it('stores a new IN_PROGRESS LOCAL match started by the caller, whatever the body says', async () => {
    const request = MatchConfigRequestSchema.parse({ ...fixtureJson('configure-request.json'), initiatorUserSubject: 'mallory' });

    const matchId = await service.configure('alice', request);

    expect(matchId).toBe('new-match-id');
    expect(repository.saved).toHaveLength(1);
    const saved = repository.saved[0]!;
    expect(saved).toMatchObject({
      matchId: 'new-match-id',
      matchStatus: 'IN_PROGRESS',
      gameMode: 'LOCAL',
      initialStartingScore: 501,
      totalLegs: 3,
      currentLegStarterPlayerSubject: 'user1_subject',
      currentTurnPlayerSubject: 'user1_subject',
      legs: [],
    });
    expect(saved.initiatorUserMatchState).toEqual({
      subject: 'alice',
      name: 'Alice',
      location: 'GB',
      highestCheckout: 0,
      bestLeg: 0,
      oneHundredAndEightyCount: 0,
      oneHundredAndFortyCount: 0,
      oneHundredCount: 0,
      legsWon: 0,
      totalMatchScore: 0,
      totalMatchDartsThrown: 0,
      firstNineScore: 0,
      firstNineDartsThrown: 0,
      dartsAtDouble: 0,
      doublesHit: 0,
      scores: [],
    });
    expect(saved.challengedUserMatchState).toMatchObject({ subject: 'user2_subject', name: 'Player 2', location: '' });
  });

  it('uses a new random UUID by default', async () => {
    const request = MatchConfigRequestSchema.parse(fixtureJson('configure-request.json'));

    const first = await new MatchService(repository, publisher).configure('alice', request);
    const second = await new MatchService(repository, publisher).configure('alice', request);

    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(second).not.toBe(first);
  });
});

describe('updateState', () => {
  beforeEach(() => repository.matches.set('m1', storedMatch()));

  it('saves an in-progress match and does not publish it', async () => {
    await service.updateState('m1', 'alice', update());

    expect(repository.saved).toEqual([update()]);
    expect(publisher.published).toEqual([]);
  });

  it('saves and publishes a completed match', async () => {
    const completed = update((json) => playLegs(json, 2, 1, 'COMPLETED'));

    await service.updateState('m1', 'alice', completed);

    expect(repository.saved).toHaveLength(1);
    expect(repository.saved[0]!.matchStatus).toBe('COMPLETED');
    expect(publisher.published).toEqual(repository.saved);
  });

  it.each([
    ['the initiator', 'initiatorUserMatchState'],
    ['the challenged player', 'challengedUserMatchState'],
  ])("clears both players' scores when %s has just won a leg", async (_, player) => {
    const legWon = update((json) => {
      json[player].scores.push({ roundScore: 40, roundIndex: 2, winningScore: true, userSubject: 'x' });
    });

    await service.updateState('m1', 'alice', legWon);

    expect(repository.saved[0]!.initiatorUserMatchState.scores).toEqual([]);
    expect(repository.saved[0]!.challengedUserMatchState.scores).toEqual([]);
  });

  it('keeps the scores when the last throw did not win the leg', async () => {
    const notWon = update((json) => {
      json.initiatorUserMatchState.scores = [
        { roundScore: 40, roundIndex: 1, winningScore: true, userSubject: 'alice' },
        { roundScore: 60, roundIndex: 2, winningScore: false, userSubject: 'alice' },
      ];
    });

    await service.updateState('m1', 'alice', notWon);

    expect(repository.saved[0]!.initiatorUserMatchState.scores).toHaveLength(2);
  });

  it('ignores an update to a completed match: no write attempted, nothing published again', async () => {
    repository.matches.set('m1', storedMatch((json) => (json.matchStatus = 'COMPLETED')));

    await service.updateState('m1', 'alice', update((json) => playLegs(json, 2, 1, 'COMPLETED')));

    expect(repository.saveCalls).toBe(0);
    expect(publisher.published).toEqual([]);
  });

  describe('the same completing save arriving again: published again (duplicates are dropped downstream)', () => {
    const final = () => update((json) => playLegs(json, 2, 1, 'COMPLETED'));

    it('after the SDK retried a write that had committed (the retry fails the save condition)', async () => {
      // The first attempt commits; its response is lost, so the SDK retries and the condition rejects the retry.
      repository.beforeSave = (matchState) => repository.matches.set('m1', structuredClone(matchState));

      await service.updateState('m1', 'alice', final());

      expect(publisher.published).toEqual([final()]);
    });

    it('from the UI, after the request failed between the save and the publish', async () => {
      publisher.failWith = new Error('queue unavailable');
      await expect(service.updateState('m1', 'alice', final())).rejects.toThrow('queue unavailable');
      expect(repository.matches.get('m1')!.matchStatus).toBe('COMPLETED');

      publisher.failWith = undefined;
      await service.updateState('m1', 'alice', final());

      expect(repository.saved).toHaveLength(1);
      expect(publisher.published).toEqual([final()]);
    });

    it('with a leg-winning visit, which is stored with the scores cleared', async () => {
      const withWinningVisit = () =>
        update((json) => {
          playLegs(json, 2, 1, 'COMPLETED');
          const winningVisit = { roundScore: 401, roundIndex: 2, winningScore: true, userSubject: 'alice' };
          json.initiatorUserMatchState.scores.push(winningVisit);
        });
      await service.updateState('m1', 'alice', withWinningVisit());

      await service.updateState('m1', 'alice', withWinningVisit());

      expect(publisher.published).toHaveLength(2);
      expect(publisher.published[1]!.initiatorUserMatchState.scores).toEqual([]);
    });
  });

  it('returns 409 for an update with fewer legs played than stored, without attempting a write', async () => {
    repository.matches.set('m1', storedMatch((json) => (json.initiatorUserMatchState.legsWon = 1)));

    await expectStatus(service.updateState('m1', 'alice', update()), 409);

    expect(repository.saveCalls).toBe(0);
    expect(publisher.published).toEqual([]);
  });

  it.each([
    ['the same number of legs (a retried save)', 0],
    ['more legs', 1],
  ])('saves an update with %s', async (_, challengedLegsWon) => {
    repository.matches.set('m1', storedMatch((json) => (json.initiatorUserMatchState.legsWon = 1)));

    await service.updateState('m1', 'alice', update((json) => playLegs(json, 1, challengedLegsWon)));

    expect(repository.saved).toHaveLength(1);
  });

  describe('a save from another tab or device landing between our read and our write', () => {
    it('that completed the match: ours is ignored, and the match is published only by that save', async () => {
      repository.beforeSave = () => {
        repository.matches.set('m1', storedMatch((json) => {
          json.matchStatus = 'COMPLETED';
          json.initiatorUserMatchState.legsWon = 2;
        }));
      };

      await service.updateState('m1', 'alice', update((json) => playLegs(json, 2, 0, 'COMPLETED')));

      expect(repository.saved).toEqual([]);
      expect(publisher.published).toEqual([]);
      expect(repository.matches.get('m1')!.initiatorUserMatchState.legsWon).toBe(2);
    });

    it('that has more legs played: ours gets 409 and the newer copy is kept', async () => {
      repository.beforeSave = () => {
        repository.matches.set('m1', storedMatch((json) => (json.initiatorUserMatchState.legsWon = 1)));
      };

      await expectStatus(service.updateState('m1', 'alice', update()), 409);

      expect(repository.saved).toEqual([]);
      expect(repository.matches.get('m1')!.initiatorUserMatchState.legsWon).toBe(1);
    });

    it('with the same legs played: ours is saved, as it would be one after the other', async () => {
      repository.beforeSave = () => repository.matches.set('m1', storedMatch());

      await service.updateState('m1', 'alice', update());

      expect(repository.saved).toEqual([update()]);
    });
  });

  it('returns 404 for an unknown match, and saves and publishes nothing', async () => {
    await expectStatus(service.updateState('missing', 'alice', update((json) => (json.matchId = 'missing'))), 404);

    expect(repository.saved).toEqual([]);
    expect(publisher.published).toEqual([]);
  });

  it('returns 403 to anyone but the initiator, including the placeholder second player', async () => {
    await expectStatus(service.updateState('m1', 'mallory', update()), 403);
    await expectStatus(service.updateState('m1', 'user2_subject', update()), 403);

    expect(repository.saved).toEqual([]);
  });

  it('checks the caller before the content', async () => {
    await expectStatus(service.updateState('m1', 'mallory', update((json) => (json.matchId = 'other'))), 403);
  });

  it('returns 400 for a match that could not have been played (claimed stats), and saves and publishes nothing', async () => {
    const inflated = update((json) => {
      playLegs(json, 2, 0, 'COMPLETED');
      json.initiatorUserMatchState.oneHundredAndEightyCount = 99;
    });

    await expectStatus(service.updateState('m1', 'alice', inflated), 400);

    expect(repository.saved).toEqual([]);
    expect(publisher.published).toEqual([]);
  });

  it.each([
    ['another matchId in the body', (json: Record<string, any>) => (json.matchId = 'someone-elses-match')],
    ['a changed initiator', (json: Record<string, any>) => (json.initiatorUserMatchState.subject = 'mallory')],
    ['a changed second player', (json: Record<string, any>) => (json.challengedUserMatchState.subject = 'mallory')],
    ['a changed starting score', (json: Record<string, any>) => (json.initialStartingScore = 301)],
    ['a changed number of legs', (json: Record<string, any>) => (json.totalLegs = 1)],
  ])('returns 400 for %s, and saves nothing', async (_, change) => {
    await expectStatus(service.updateState('m1', 'alice', update(change)), 400);

    expect(repository.saved).toEqual([]);
    expect(publisher.published).toEqual([]);
  });
});

describe('restore', () => {
  beforeEach(() => repository.matches.set('m1', storedMatch()));

  it('returns the stored match to its initiator', async () => {
    expect(await service.restore('m1', 'alice')).toEqual(storedMatch());
  });

  it('returns 403 to anyone else, including the placeholder second player', async () => {
    await expectStatus(service.restore('m1', 'mallory'), 403);
    await expectStatus(service.restore('m1', 'user2_subject'), 403);
  });

  it('returns 404 for an unknown match', async () => {
    await expectStatus(service.restore('missing', 'alice'), 404);
  });
});
