import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';

describe('loadConfig', () => {
  const required = {
    MATCH_COMPLETION_QUEUE_URL: 'https://sqs.example/queue.fifo',
    ROUND_THE_BOARD_QUEUE_URL: 'https://sqs.example/round-the-board.fifo',
    COGNITO_DOMAIN: 'auth.example.test',
  };

  it('reads the environment, with the local table names as defaults', () => {
    expect(loadConfig(required)).toEqual({
      usersTableName: 'users',
      matchesTableName: 'matches',
      matchHistoryTableName: 'match-history',
      roundTheBoardHistoryTableName: 'round-the-board-history',
      tournamentsTableName: 'tournaments',
      venuesTableName: 'venues',
      matchCompletionQueueUrl: 'https://sqs.example/queue.fifo',
      roundTheBoardQueueUrl: 'https://sqs.example/round-the-board.fifo',
      userInfoUrl: 'https://auth.example.test/oauth2/userInfo',
    });
    expect(
      loadConfig({
        ...required,
        DYNAMODB_USERS_TABLE: 'dartsy-users',
        DYNAMODB_MATCHES_TABLE: 'dartsy-matches',
        DYNAMODB_MATCH_HISTORY_TABLE: 'dartsy-match-history',
        DYNAMODB_ROUND_THE_BOARD_HISTORY_TABLE: 'dartsy-round-the-board-history',
        DYNAMODB_TOURNAMENTS_TABLE: 'dartsy-tournaments',
        DYNAMODB_VENUES_TABLE: 'dartsy-venues',
      }),
    ).toMatchObject({
      usersTableName: 'dartsy-users',
      matchesTableName: 'dartsy-matches',
      matchHistoryTableName: 'dartsy-match-history',
      roundTheBoardHistoryTableName: 'dartsy-round-the-board-history',
      tournamentsTableName: 'dartsy-tournaments',
      venuesTableName: 'dartsy-venues',
    });
  });

  it('takes the userInfo URL as given, for the full-stack browser tests', () => {
    expect(loadConfig({ ...required, COGNITO_USER_INFO_URL: 'http://fake-cognito:9000/oauth2/userInfo' }).userInfoUrl)
      .toBe('http://fake-cognito:9000/oauth2/userInfo');
  });

  it.each(['MATCH_COMPLETION_QUEUE_URL', 'ROUND_THE_BOARD_QUEUE_URL', 'COGNITO_DOMAIN'])('fails the cold start without %s', (name) => {
    expect(() => loadConfig({ ...required, [name]: '' })).toThrow(`${name} must be set`);
  });
});
