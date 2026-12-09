import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';

describe('loadConfig', () => {
  const required = {
    MATCH_COMPLETION_QUEUE_URL: 'https://sqs.example/queue.fifo',
    COGNITO_DOMAIN: 'auth.example.test',
  };

  it('reads the environment, with the local table names as defaults', () => {
    expect(loadConfig(required)).toEqual({
      usersTableName: 'users',
      matchesTableName: 'matches',
      matchCompletionQueueUrl: 'https://sqs.example/queue.fifo',
      cognitoDomain: 'auth.example.test',
    });
    expect(loadConfig({ ...required, DYNAMODB_USERS_TABLE: 'dartsy-users', DYNAMODB_MATCHES_TABLE: 'dartsy-matches' }))
      .toMatchObject({ usersTableName: 'dartsy-users', matchesTableName: 'dartsy-matches' });
  });

  it.each(['MATCH_COMPLETION_QUEUE_URL', 'COGNITO_DOMAIN'])('fails the cold start without %s', (name) => {
    expect(() => loadConfig({ ...required, [name]: '' })).toThrow(`${name} must be set`);
  });
});
