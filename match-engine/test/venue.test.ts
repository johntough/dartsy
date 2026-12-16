import { describe, expect, it } from 'vitest';
import { VENUE_NAME_MAX_LENGTH, VENUE_SCOPE, VenueNameSchema, normaliseKey, toVenue } from '../src/venue';

describe('normaliseKey', () => {
  it.each([
    ['The Rose & Crown', 'the-rose-and-crown'],
    ['the rose and crown ', 'the-rose-and-crown'],
    ['THE ROSE AND CROWN!', 'the-rose-and-crown'],
    ['  The   Crown\t', 'the-crown'],
    ["O'Neill's Bar", 'oneills-bar'],
    ['Rose&Crown', 'rose-and-crown'],
    ['Café 22', 'café-22'],
    ['Ｔｈｅ Ｃｒｏｗｎ', 'the-crown'],
    ['The Crown, Leeds', 'the-crown-leeds'],
    ['!!!', ''],
    ['', ''],
  ])('%j is %j', (name, key) => {
    expect(normaliseKey(name)).toBe(key);
  });
});

describe('VenueNameSchema', () => {
  it('trims a name', () => {
    expect(VenueNameSchema.parse('  The Crown ')).toBe('The Crown');
  });

  it(`accepts 1 to ${VENUE_NAME_MAX_LENGTH} characters`, () => {
    expect(VenueNameSchema.safeParse('X').success).toBe(true);
    expect(VenueNameSchema.safeParse('x'.repeat(40)).success).toBe(true);
    expect(VenueNameSchema.safeParse('x'.repeat(41)).success).toBe(false);
    expect(VenueNameSchema.safeParse('   ').success).toBe(false);
  });

  it('refuses control characters, and a name with no letter or digit', () => {
    expect(VenueNameSchema.safeParse('The\u0000Crown').success).toBe(false);
    expect(VenueNameSchema.safeParse('The\u200bCrown').success).toBe(false);
    expect(VenueNameSchema.safeParse('?!').success).toBe(false);
    expect(VenueNameSchema.safeParse('?').success).toBe(false);
  });
});

describe('toVenue', () => {
  it('reads only the fields a venue has', () => {
    expect(
      toVenue({
        scope: VENUE_SCOPE,
        venueKey: 'the-crown',
        displayName: 'The Crown',
        tournamentCount: 3,
        lastTournamentAt: '2026-12-01T19:00:00.000Z',
      }),
    ).toEqual({ venueKey: 'the-crown', displayName: 'The Crown', tournamentCount: 3, lastTournamentAt: '2026-12-01T19:00:00.000Z' });
  });

  it('throws on an item that isn\'t a venue', () => {
    expect(() => toVenue({ venueKey: 'the-crown' })).toThrow();
  });

  it('keeps every venue under one partition', () => {
    expect(VENUE_SCOPE).toBe('VENUE');
  });
});
