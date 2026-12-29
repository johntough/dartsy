import { describe, expect, it } from 'vitest';
import {
  AddressSchema,
  CreateLeagueRequestSchema,
  CreateSeasonRequestSchema,
  RenameTeamRequestSchema,
  RulesSchema,
  SaveFixturesRequestSchema,
  SaveResultRequestSchema,
  StoredDivisionSchema,
  StoredLeagueSchema,
  StoredPlayOffSchema,
  currentSeason,
  listingOf,
  nameOrder,
  toSummary,
  viewFor,
} from '../src/league';
import { DIVISIONS, RULES, SEASON_ID, createLeagueRequest, createSeasonRequest, fixture, freeWeek, listedSeason, storedDivision, storedLeague, storedPlayOff, uuid } from './fakes';

const accepts = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) => schema.safeParse(value).success;
/** With rules for as many divisions as there are, unless they're given. */
type Change = { divisions?: string[][]; [field: string]: unknown };
const league = (change: Change) => accepts(CreateLeagueRequestSchema, { ...createLeagueRequest(change), ...change });
const season = (change: Change) => accepts(CreateSeasonRequestSchema, { ...createSeasonRequest(change), ...change });
/** `count` different team names, from `first`. */
const teams = (count: number, first = 1) => Array.from({ length: count }, (_, index) => `Team ${first + index}`);

describe("divisions' names (D52)", () => {
  const two = [teams(2), teams(2, 3)];

  it.each([
    [undefined, true],
    [['Gold', 'Silver'], true],
    [['Gold', ''], true],
    [['x'.repeat(20), ''], true],
    [['x'.repeat(21), ''], false],
    [['a\u0007', ''], false],
    [['Gold', ' GOLD '], false],
    [['Division 2', ''], false],
    [['Division 1', ''], true],
    [['Gold'], false],
    [['Gold', 'Silver', 'Bronze'], false],
  ])('%j: %s', (divisionNames, isAccepted) => {
    expect([league, season].map((accepted) => accepted({ divisions: two, divisionNames }))).toEqual([isAccepted, isAccepted]);
  });

  it('says what is wrong with them', () => {
    const problems = (divisionNames: string[]) =>
      CreateSeasonRequestSchema.safeParse({ ...createSeasonRequest(), divisions: two, divisionNames }).error?.issues.map(({ message }) => message);
    expect(problems(['Gold', 'gold'])).toEqual(['Division names must all be different']);
    expect(problems(['Gold'])).toEqual(['There must be a name for each division']);
    expect(problems(['a\u0007', ''])).toEqual(['Unprintable characters']);
  });
});

describe("divisions' rules (D53)", () => {
  const other = { bestOf: 7, win: 2, draw: null };

  it.each([
    [[RULES, RULES], true],
    [[RULES, other], true],
    [[RULES], false],
    [[RULES, other, RULES], false],
    [[RULES, { ...other, draw: 1 }], false],
    [RULES, false],
  ])('%j: %s', (rules, isAccepted) => {
    expect([league, season].map((accepted) => accepted({ rules }))).toEqual([isAccepted, isAccepted]);
  });

  it('says if there are too few', () => {
    const parsed = CreateLeagueRequestSchema.safeParse({ ...createLeagueRequest(), rules: [RULES] });
    expect(parsed.error?.issues.map(({ message }) => message)).toEqual(['There must be rules for each division']);
  });
});

describe('AddressSchema', () => {
  it.each(['ewdl', 'abc', '123', 'east-leeds-2', 'x'.repeat(30), 'news', 'seasons'])('accepts %s', (address) => {
    expect(AddressSchema.parse(address)).toBe(address);
  });

  it('ignores capitals and spaces around it', () => {
    expect(AddressSchema.parse(' EWDL ')).toBe('ewdl');
  });

  it.each(['', 'ab', 'x'.repeat(31), 'a b c', '-abc', 'abc-', 'a--b', 'café', 'a/b', 'abc.', 'new', 'season', 'join', 'NEW'])(
    'refuses %j',
    (address) => {
      expect(accepts(AddressSchema, address)).toBe(false);
    },
  );
});

describe('CreateLeagueRequestSchema', () => {
  it('trims names and the description', () => {
    const parsed = CreateLeagueRequestSchema.parse(
      createLeagueRequest({ name: ' East ', description: ' Mondays\n\nat 8 ', divisions: [[' Crown ', 'Swan']] }),
    );
    expect(parsed).toMatchObject({ name: 'East', description: 'Mondays\n\nat 8', divisions: [['Crown', 'Swan']] });
  });

  it.each([
    ['a name of 40', { name: 'x'.repeat(40) }, true],
    ['a name of 41', { name: 'x'.repeat(41) }, false],
    ['no name', { name: '  ' }, false],
    ['a name with nothing to sort by', { name: '!!!' }, false],
    ['a name with a control character', { name: 'a\tb' }, false],
    ['no description', { description: '' }, true],
    ['a description of 300', { description: 'x'.repeat(300) }, true],
    ['a description of 301', { description: 'x'.repeat(301) }, false],
    ['a description with a control character', { description: 'a\nb\u0007' }, false],
    ['an ID that is no UUID', { leagueId: 'ewdl' }, false],
    ['no choice of who can view', { isPublic: undefined }, false],
  ])('%s: %s', (_, change, valid) => {
    expect(league(change)).toBe(valid);
  });

  it.each([
    ['no divisions', [], false],
    ['5 divisions', [1, 3, 5, 7, 9].map((first) => teams(2, first)), true],
    ['6 divisions', [1, 3, 5, 7, 9, 11].map((first) => teams(2, first)), false],
    ['1 team', [teams(1)], false],
    ['15 teams', [teams(15)], true],
    ['16 teams', [teams(16)], false],
    ['a team name of 30', [['x'.repeat(30), 'Swan']], true],
    ['a team name of 31', [['x'.repeat(31), 'Swan']], false],
    ['an empty team name', [[' ', 'Swan']], false],
    ['an unprintable team name', [['a\tb', 'Swan']], false],
    ['names that only look alike in capitals', [['Straße', 'Strasse']], true],
    ['one name twice, in other capitals and another division', [['Crown', 'Swan'], ['Bell', 'CROWN']], false],
  ])('%s: valid is %s', (_, divisions, valid) => {
    expect(league({ divisions })).toBe(valid);
  });
});

describe('RulesSchema', () => {
  it.each([
    ['best of 12 with a draw', RULES, true],
    ['best of 11 with none', { bestOf: 11, win: 2, draw: null }, true],
    ['best of 12 with none', { bestOf: 12, win: 2, draw: null }, false],
    ['best of 11 with a draw', { bestOf: 11, win: 2, draw: 1 }, false],
    ['best of 1', { bestOf: 1, win: 1, draw: null }, true],
    ['best of 0', { bestOf: 0, win: 1, draw: 0 }, false],
    ['best of 31', { bestOf: 31, win: 10, draw: null }, true],
    ['best of 32', { bestOf: 32, win: 10, draw: 0 }, false],
    ['a win worth 0', { bestOf: 1, win: 0, draw: null }, false],
    ['a win worth 11', { bestOf: 1, win: 11, draw: null }, false],
    ['a draw worth a win', { bestOf: 2, win: 2, draw: 2 }, true],
    ['a draw worth more', { bestOf: 2, win: 2, draw: 3 }, false],
    ['a draw worth less than nothing', { bestOf: 2, win: 2, draw: -1 }, false],
  ])('%s: %o is %s', (_, rules, valid) => {
    expect(accepts(RulesSchema, rules)).toBe(valid);
  });
});

describe('season, fixture and team requests', () => {
  it.each([
    ['a name of 30', { name: 'x'.repeat(30) }, true],
    ['a name of 31', { name: 'x'.repeat(31) }, false],
    ['no name', { name: ' ' }, false],
    ['an unprintable name', { name: '20\t27' }, false],
    ['a date that does not exist', { startDate: '2027-02-29' }, false],
    ['a time', { startDate: '2027-01-04T00:00:00Z' }, false],
    ['version 0', { expectedVersion: 0 }, false],
    ['an ID that is no UUID', { seasonId: '2027' }, false],
  ])('a season with %s: valid is %s', (_, change, valid) => {
    expect(season(change)).toBe(valid);
  });

  it.each([
    ['a break', {}, true],
    ['a title of 40', { title: 'x'.repeat(40) }, true],
    ['a title of 41', { title: 'x'.repeat(41) }, false],
    ['no title', { title: ' ' }, false],
    ['an unprintable title', { title: 'a\tb' }, false],
    ['a description of 200, on two lines', { description: `a\n${'x'.repeat(198)}` }, true],
    ['a description of 201', { description: 'x'.repeat(201) }, false],
    ['no description', { description: undefined }, false],
    ['a short ID', { freeWeekId: 'freewee' }, false],
    ['a long ID', { freeWeekId: 'freeweek1' }, false],
    ['a date that does not exist', { date: '2027-04-31' }, false],
    ['a team', { kind: 'team', teamId: 't1' }, true],
    ['a team not said', { kind: 'team' }, false],
    ['another kind', { kind: 'other' }, false],
  ])('a free week with %s: %o is %s', (_, change, valid) => {
    const freeWeeks = [{ ...freeWeek(1), ...change }];
    expect(accepts(SaveFixturesRequestSchema, { fixtures: [], freeWeeks, expectedVersion: 1 })).toBe(valid);
  });

  it('a play-off from before there were venues is at the home team, and any other is as chosen (D51)', () => {
    const { venue, ...before } = storedPlayOff(1);
    expect(StoredPlayOffSchema.parse(before).venue).toBe(venue);
    expect(StoredPlayOffSchema.parse({ ...before, venue: 'Hall' }).venue).toBe('Hall');
  });

  it('a division stored before there were free weeks has none', () => {
    const { freeWeeks, ...before } = storedDivision(1);
    expect(StoredDivisionSchema.parse(before).freeWeeks).toEqual(freeWeeks);
  });

  it.each([
    ['one', {}, true],
    ['a venue', { venue: 'x'.repeat(40) }, true],
    ['a venue with no name', { venue: ' ' }, false],
    ['a venue with too long a name', { venue: 'x'.repeat(41) }, false],
    ['a venue with a control character', { venue: 'a\u0007' }, false],
    ['a postponement', { isPostponed: true }, true],
    ['a postponement that is off', { isPostponed: false }, false],
    ['a short ID', { fixtureId: 'fixture' }, false],
    ['a long ID', { fixtureId: 'fixture12' }, false],
    ['an ID with other characters', { fixtureId: 'fixture#' }, false],
    ['a date that does not exist', { date: '2027-04-31' }, false],
  ])('a fixture with %s: %o is %s', (_, change, valid) => {
    expect(accepts(SaveFixturesRequestSchema, { fixtures: [{ ...fixture(1), ...change }], expectedVersion: 1 })).toBe(valid);
  });

  const by = { teamId: 't1', player: 'Dave S' };
  const score = { home: 7, away: 5 };
  const entered = (change = {}) => ({ result: { score, oneEighties: [], checkouts: [], bestLegs: [], ...change }, expectedChangeId: null });

  it.each([
    ['a score alone', {}, true],
    ['a score below 0', { score: { home: 7, away: -1 } }, false],
    ['a score with a home side below 0', { score: { home: -1, away: 7 } }, false],
    ['half a game', { score: { home: 6.5, away: 5 } }, false],
    ['no score', { score: null }, false],
    ['50 180s', { oneEighties: [{ ...by, count: 50 }] }, true],
    ['51 180s', { oneEighties: [{ ...by, count: 51 }] }, false],
    ['no 180s by someone', { oneEighties: [{ ...by, count: 0 }] }, false],
    ['a checkout of 170', { checkouts: [{ ...by, score: 170 }] }, true],
    ['a checkout of 169', { checkouts: [{ ...by, score: 169 }] }, false],
    ['a leg of 6 darts', { bestLegs: [{ ...by, darts: 6 }] }, true],
    ['a leg of 5 darts', { bestLegs: [{ ...by, darts: 5 }] }, false],
    ['a leg of 99 darts', { bestLegs: [{ ...by, darts: 99 }] }, true],
    ['a leg of 100 darts', { bestLegs: [{ ...by, darts: 100 }] }, false],
    ['a player name of 24', { bestLegs: [{ ...by, player: 'x'.repeat(24), darts: 15 }] }, true],
    ['a player name of 25', { bestLegs: [{ ...by, player: 'x'.repeat(25), darts: 15 }] }, false],
    ['no player name', { bestLegs: [{ ...by, player: ' ', darts: 15 }] }, false],
    ['an unprintable player name', { bestLegs: [{ ...by, player: 'a\tb', darts: 15 }] }, false],
  ])('a result with %s: %o is %s', (_, change, valid) => {
    expect(accepts(SaveResultRequestSchema, entered(change))).toBe(valid);
  });

  it("trims a player's name", () => {
    const parsed = SaveResultRequestSchema.parse(entered({ oneEighties: [{ ...by, player: ' Dave S ', count: 1 }] }));
    expect(parsed.result?.oneEighties[0]?.player).toBe('Dave S');
  });

  it('clears a result only if the caller saw one', () => {
    expect(accepts(SaveResultRequestSchema, { result: null, expectedChangeId: 'change-1' })).toBe(true);
    expect(accepts(SaveResultRequestSchema, { result: null, expectedChangeId: null })).toBe(false);
    expect(accepts(SaveResultRequestSchema, { ...entered(), expectedChangeId: 'change-1' })).toBe(true);
    expect(accepts(SaveResultRequestSchema, { result: null })).toBe(false);
  });

  it('trims a new team name', () => {
    expect(RenameTeamRequestSchema.parse({ name: ' Bell ', expectedVersion: 1 }).name).toBe('Bell');
  });
});

const live = (change = {}) => listedSeason('live', { seasonId: uuid(111), ...change });
const complete = (n: number, startDate: string) => listedSeason('complete', { seasonId: uuid(n), startDate });

describe('StoredLeagueSchema', () => {
  it('reads a league stored before there were invitations or codes', () => {
    const { invitations, seasonsAllowed, ...older } = storedLeague();
    expect(StoredLeagueSchema.parse(older)).toEqual({ ...older, invitations, seasonsAllowed: 0 });
  });
});

describe('listingOf', () => {
  it.each([
    ['nothing', [], undefined],
    ['a draft', [listedSeason('draft')], undefined],
    ['a live season among others', [listedSeason('complete'), live(), listedSeason('draft')], 'active'],
    ['a completed season and a draft', [listedSeason('draft'), listedSeason('complete')], 'finished'],
  ])('with %s', (_, seasons, listing) => {
    expect(listingOf(storedLeague({ seasons }))).toBe(listing);
  });
});

describe('currentSeason', () => {
  const current = (seasons: ReturnType<typeof listedSeason>[]) => currentSeason(storedLeague({ seasons }))?.seasonId;

  it('is the live season, even if a completed one started later', () => {
    expect(current([listedSeason('draft'), complete(1, '2028-01-01'), live()])).toBe(uuid(111));
  });

  it('is otherwise the completed one that started last, whenever it was entered', () => {
    expect(current([complete(1, '2025-01-01'), complete(2, '2026-01-01'), complete(3, '2024-01-01'), listedSeason('draft')])).toBe(uuid(2));
  });

  it('is otherwise the draft, or none', () => {
    expect(current([listedSeason('draft')])).toBe(SEASON_ID);
    expect(current([])).toBeUndefined();
  });
});

describe('toSummary and nameOrder', () => {
  it("counts the current season's divisions and teams", () => {
    expect(toSummary(storedLeague({ addresses: ['ewdl', 'old'], seasons: [live({ divisionCount: 3, teamCount: 20 })] }))).toEqual({
      leagueId: uuid(1),
      address: 'ewdl',
      name: 'East Leeds Darts',
      creatorName: 'Alice',
      season: { name: '2027', status: 'live' },
      divisionCount: 3,
      teamCount: 20,
    });
  });

  it("counts the league's own before its first season", () => {
    expect(toSummary(storedLeague())).toMatchObject({ season: null, divisionCount: DIVISIONS.length, teamCount: 5 });
  });

  it('orders by name, whatever its capitals, then ID', () => {
    expect(nameOrder({ name: 'East & West', leagueId: 'x' })).toBe('east-and-west#x');
  });
});

describe('viewFor', () => {
  const bob = { adminId: uuid(902), subject: 'bob', name: 'Bob', isCreator: false };
  const stored = storedLeague({
    addresses: ['ewdl', 'old-1', 'old-2'],
    invitations: [{ invitationId: 'i-1', codeHash: 'secret-hash', createdAt: 'then', expiresAt: 'later' }],
    administrators: [bob, ...storedLeague().administrators],
    seasons: [live(), listedSeason('draft')],
    version: 4,
  });

  it('gives an administrator everything, drafts included, and no account subject', () => {
    const view = viewFor(stored, 'bob');
    expect(view).toEqual({
      leagueId: uuid(1),
      address: 'ewdl',
      name: 'East Leeds Darts',
      description: 'Mondays',
      isPublic: true,
      creatorName: 'Alice',
      role: 'administrator',
      seasons: stored.seasons,
      currentSeasonId: uuid(111),
      manage: {
        version: 4,
        oldAddresses: ['old-1', 'old-2'],
        administrators: [
          { adminId: uuid(902), name: 'Bob', isCreator: false, isYou: true },
          { adminId: uuid(901), name: 'Alice', isCreator: true, isYou: false },
        ],
        invitations: null,
        setup: stored.setup,
        seasonsAllowed: 1,
      },
    });
    expect(JSON.stringify(view)).not.toMatch(/subject|"alice"|"bob"/);
    expect(viewFor(stored, 'alice')?.role).toBe('creator');
  });

  it('gives the creator the unused invitations too, but nothing that finds or uses one', () => {
    const view = viewFor(stored, 'alice');
    expect(view?.manage?.invitations).toEqual([{ invitationId: 'i-1', createdAt: 'then', expiresAt: 'later' }]);
    expect(JSON.stringify(view)).not.toMatch(/subject|hash/i);
  });

  it('gives anyone else no draft and nothing to manage', () => {
    expect(viewFor(stored, 'carol')).toMatchObject({ role: 'viewer', seasons: [live()], manage: null });
  });

  it("hides a league that's never gone live from anyone else", () => {
    const draft = storedLeague({ seasons: [listedSeason('draft')] });
    expect(viewFor(draft, 'carol')).toBeUndefined();
    expect(viewFor(draft, 'alice')?.currentSeasonId).toBe(SEASON_ID);
    expect(viewFor(storedLeague(), 'alice')?.currentSeasonId).toBeNull();
  });
});
