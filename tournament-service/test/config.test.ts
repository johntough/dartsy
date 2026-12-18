import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';

describe('loadConfig', () => {
  it('reads the environment, with the local table names as defaults', () => {
    expect(loadConfig({})).toEqual({ usersTableName: 'users', tournamentsTableName: 'tournaments', venuesTableName: 'venues', tournamentScoringTableName: 'tournament-scoring' });
    expect(
      loadConfig({
        DYNAMODB_USERS_TABLE: 'dartsy-users',
        DYNAMODB_TOURNAMENTS_TABLE: 'dartsy-tournaments',
        DYNAMODB_VENUES_TABLE: 'dartsy-venues',
        DYNAMODB_TOURNAMENT_SCORING_TABLE: 'dartsy-tournament-scoring',
      }),
    ).toEqual({ usersTableName: 'dartsy-users', tournamentsTableName: 'dartsy-tournaments', venuesTableName: 'dartsy-venues', tournamentScoringTableName: 'dartsy-tournament-scoring' });
  });
});
