import { HttpError } from '@dartsy/shared/http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_VISITS, NO_LIVE_PUBLISHER, VisitsRequestSchema, announce, checkVisits, legUnderWay } from '../src/board-live';
import { logger } from '../src/config';
import { RecordingPublisher, scoringOf, storedTournament } from './fakes';

afterEach(() => {
  vi.restoreAllMocks();
});

const visit = (score: number, dartsAtDouble = 0) => ({ score, dartsAtDouble });
const request = (change: object = {}) => ({
  attempt: 2,
  legs: { top: 0, bottom: 1 },
  seq: 1,
  starter: 'top',
  visits: { top: [visit(60)], bottom: [] },
  ...change,
});
const accepts = (body: unknown) => VisitsRequestSchema.safeParse(body).success;

describe('VisitsRequestSchema (tournament-live-viewing, D5)', () => {
  it('takes the leg under way: legs won, a sequence from 1, who threw first and the visits', () => {
    expect(VisitsRequestSchema.parse(request())).toEqual(request());
    expect(accepts(request({ visits: { top: [], bottom: [] } }))).toBe(true);
    expect(accepts(request({ starter: 'bottom', seq: Number.MAX_SAFE_INTEGER }))).toBe(true);
  });

  it('refuses anything else', () => {
    for (const change of [
      { attempt: 1.5 },
      { legs: { top: -1, bottom: 0 } },
      { legs: { top: 0 } },
      { seq: 0 },
      { seq: 1.5 },
      { seq: Number.MAX_SAFE_INTEGER + 1 },
      { starter: 'left' },
      { visits: { top: [] } },
      { visits: { top: [visit(181)], bottom: [] } },
      { visits: { top: [visit(-1)], bottom: [] } },
      { visits: { top: [visit(60.5)], bottom: [] } },
      { visits: { top: [visit(60, 4)], bottom: [] } },
      { visits: { top: [visit(60, -1)], bottom: [] } },
      { visits: { top: [{ score: 60 }], bottom: [] } },
      { visits: { top: [{ ...visit(60), darts: 3 }], bottom: [] } },
      { visits: { top: [], bottom: [], middle: [] } },
      { extra: true },
    ]) {
      expect(accepts(request(change)), JSON.stringify(change)).toBe(false);
    }
    expect(accepts({ ...request(), seq: undefined })).toBe(false);
  });

  it(`takes at most ${MAX_VISITS} visits a side`, () => {
    const visits = (count: number) => Array.from({ length: count }, () => visit(0));
    expect(accepts(request({ visits: { top: visits(50), bottom: visits(50) } }))).toBe(true);
    expect(accepts(request({ visits: { top: visits(51), bottom: visits(50) } }))).toBe(false);
    expect(accepts(request({ visits: { top: visits(50), bottom: visits(51) } }))).toBe(false);
  });
});

describe('checkVisits (D6)', () => {
  const statusOf = (change: object, startingScore = 501) => {
    try {
      checkVisits(VisitsRequestSchema.parse(request(change)), startingScore);
      return undefined;
    } catch (error) {
      return (error as HttpError).statusCode;
    }
  };
  const legOf = (top: number[], bottom: number[], starter = 'top') => ({
    starter,
    visits: { top: top.map((score) => visit(score)), bottom: bottom.map((score) => visit(score)) },
  });

  it('takes as many visits for the side that threw first as the other side, or one more', () => {
    expect(statusOf(legOf([], []))).toBeUndefined();
    expect(statusOf(legOf([60], []))).toBeUndefined();
    expect(statusOf(legOf([60], [60]))).toBeUndefined();
    expect(statusOf(legOf([], [60], 'bottom'))).toBeUndefined();
    expect(statusOf(legOf([60], [60, 60], 'bottom'))).toBeUndefined();

    expect(statusOf(legOf([], [60]))).toBe(400);
    expect(statusOf(legOf([60, 60], []))).toBe(400);
    expect(statusOf(legOf([60], [], 'bottom'))).toBe(400);
    expect(statusOf(legOf([], [60, 60], 'bottom'))).toBe(400);
  });

  it('refuses a total no three darts can make, for either side', () => {
    for (const score of [163, 166, 169, 172, 173, 175, 176, 178, 179]) {
      expect(statusOf(legOf([score], [])), String(score)).toBe(400);
      expect(statusOf(legOf([60], [score])), String(score)).toBe(400);
    }
    for (const score of [0, 1, 160, 161, 162, 164, 165, 167, 168, 170, 171, 174, 177, 180]) {
      expect(statusOf(legOf([score], [])), String(score)).toBeUndefined();
    }
  });

  it("refuses visits that check out or leave 1: a leg-end save brings the winning visit", () => {
    expect(statusOf(legOf([180, 180, 139], [0, 0]))).toBeUndefined();
    expect(statusOf(legOf([180, 180, 140], [0, 0]))).toBe(400);
    expect(statusOf(legOf([180, 180, 141], [0, 0]))).toBe(400);
    expect(statusOf(legOf([180, 180], [180, 180, 140], 'bottom'))).toBe(400);
    expect(statusOf(legOf([100, 99], [100]), 201)).toBeUndefined();
    expect(statusOf(legOf([100, 100], [100]), 201)).toBe(400);
  });
});

describe('legUnderWay (D8, D18)', () => {
  const currentLeg = { starter: 'top' as const, visits: { top: [visit(60)], bottom: [] }, seq: 3 };
  const live = { matchIndex: 4, attempt: 9, legs: { top: 1, bottom: 2 }, currentLeg };

  it("is the board's leg under way, for this match's attempt at the point it's at", () => {
    expect(legUnderWay(live, 4, 9, { top: 1, bottom: 2 })).toBe(currentLeg);
  });

  it('is none for another match, attempt or point in it, or with none kept', () => {
    expect(legUnderWay(live, 5, 9, { top: 1, bottom: 2 })).toBeUndefined();
    expect(legUnderWay(live, 4, 8, { top: 1, bottom: 2 })).toBeUndefined();
    expect(legUnderWay(live, 4, 9, { top: 2, bottom: 2 })).toBeUndefined();
    expect(legUnderWay(live, 4, 9, { top: 1, bottom: 3 })).toBeUndefined();
    expect(legUnderWay({ ...live, currentLeg: undefined }, 4, 9, { top: 1, bottom: 2 })).toBeUndefined();
    expect(legUnderWay(null, 4, 9, { top: 1, bottom: 2 })).toBeUndefined();
    expect(legUnderWay(undefined, 4, 9, { top: 1, bottom: 2 })).toBeUndefined();
  });
});

describe('announce (D9, D10)', () => {
  const event = { type: 'stopped', attempt: 2 } as const;
  const watched = storedTournament({ scoring: scoringOf({ liveViewing: true }) });

  it('publishes to the match of a tournament with live viewing', async () => {
    const publisher = new RecordingPublisher();
    await announce(publisher, watched, 3, event);
    expect(publisher.events).toEqual([{ tournamentId: watched.tournamentId, matchIndex: 3, event }]);
  });

  it("publishes nothing for any other tournament", async () => {
    const publisher = new RecordingPublisher();
    await announce(publisher, storedTournament({ scoring: scoringOf() }), 3, event);
    await announce(publisher, storedTournament(), 3, event);
    expect(publisher.events).toEqual([]);
  });

  it("logs a failure rather than failing what was done", async () => {
    const warn = vi.spyOn(logger, 'warn');
    const publisher = new RecordingPublisher();
    publisher.fails = true;

    await announce(publisher, watched, 3, event);

    expect(warn).toHaveBeenCalledWith(
      `Couldn't tell the viewers of match 3 of tournament ${watched.tournamentId}`,
      expect.objectContaining({ event: 'live_publish_failed', tournamentId: watched.tournamentId, type: 'stopped' }),
    );
  });

  it('has a publisher that publishes nowhere, for when there is nowhere yet', async () => {
    await expect(NO_LIVE_PUBLISHER.publish(watched.tournamentId, 0, event)).resolves.toBeUndefined();
  });
});
