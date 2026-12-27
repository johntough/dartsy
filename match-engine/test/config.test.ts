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
      bobs27HistoryTableName: 'bobs-27-history',
      finish121HistoryTableName: 'finish-121-history',
      cricketHistoryTableName: 'cricket-history',
      matchCompletionQueueUrl: 'https://sqs.example/queue.fifo',
      roundTheBoardQueueUrl: 'https://sqs.example/round-the-board.fifo',
      userInfoUrl: 'https://auth.example.test/oauth2/userInfo',
      userPoolId: undefined,
    });
    expect(
      loadConfig({
        ...required,
        COGNITO_USER_POOL_ID: 'eu-west-2_pool',
        DYNAMODB_USERS_TABLE: 'dartsy-users',
        DYNAMODB_MATCHES_TABLE: 'dartsy-matches',
        DYNAMODB_MATCH_HISTORY_TABLE: 'dartsy-match-history',
        DYNAMODB_ROUND_THE_BOARD_HISTORY_TABLE: 'dartsy-round-the-board-history',
        DYNAMODB_BOBS_27_HISTORY_TABLE: 'dartsy-bobs-27-history',
        DYNAMODB_FINISH_121_HISTORY_TABLE: 'dartsy-finish-121-history',
        DYNAMODB_CRICKET_HISTORY_TABLE: 'dartsy-cricket-history',
      }),
    ).toMatchObject({
      userPoolId: 'eu-west-2_pool',
      usersTableName: 'dartsy-users',
      matchesTableName: 'dartsy-matches',
      matchHistoryTableName: 'dartsy-match-history',
      roundTheBoardHistoryTableName: 'dartsy-round-the-board-history',
      bobs27HistoryTableName: 'dartsy-bobs-27-history',
      finish121HistoryTableName: 'dartsy-finish-121-history',
      cricketHistoryTableName: 'dartsy-cricket-history',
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
