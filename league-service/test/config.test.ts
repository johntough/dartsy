import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';

describe('loadConfig', () => {
  it('reads the environment, with the local table names as defaults', () => {
    expect(loadConfig({})).toEqual({ usersTableName: 'users', leaguesTableName: 'leagues' });
    expect(loadConfig({ DYNAMODB_USERS_TABLE: 'dartsy-users', DYNAMODB_LEAGUES_TABLE: 'dartsy-leagues' })).toEqual({
      usersTableName: 'dartsy-users',
      leaguesTableName: 'dartsy-leagues',
    });
  });
});
