import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';

describe('loadConfig', () => {
  it('reads the environment, with the local table names as defaults', () => {
    expect(loadConfig({})).toEqual({
      usersTableName: 'users',
      tournamentsTableName: 'tournaments',
      venuesTableName: 'venues',
      tournamentScoringTableName: 'tournament-scoring',
      liveEventsHttpDns: null,
      region: 'eu-west-2',
    });
    expect(
      loadConfig({
        DYNAMODB_USERS_TABLE: 'dartsy-users',
        DYNAMODB_TOURNAMENTS_TABLE: 'dartsy-tournaments',
        DYNAMODB_VENUES_TABLE: 'dartsy-venues',
        DYNAMODB_TOURNAMENT_SCORING_TABLE: 'dartsy-tournament-scoring',
        LIVE_EVENTS_HTTP_DNS: 'abc.appsync-api.eu-west-2.amazonaws.com',
        AWS_REGION: 'eu-west-1',
      }),
    ).toEqual({
      usersTableName: 'dartsy-users',
      tournamentsTableName: 'dartsy-tournaments',
      venuesTableName: 'dartsy-venues',
      tournamentScoringTableName: 'dartsy-tournament-scoring',
      liveEventsHttpDns: 'abc.appsync-api.eu-west-2.amazonaws.com',
      region: 'eu-west-1',
    });
  });
});
