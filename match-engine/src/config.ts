import { Logger } from '@aws-lambda-powertools/logger';
import { userInfoUrl } from './cognito-user-info';

/** JSON logs with the Lambda request ID. Level from POWERTOOLS_LOG_LEVEL (default INFO). */
export const logger = new Logger({ serviceName: 'match-engine' });

/** The current time. Injected so match expiry can be tested. */
export type Clock = () => Date;

export const systemClock: Clock = () => new Date();

export interface Config {
  /** The shared users table (created by dynamodb/init.sh locally, provisioned outside the app in AWS). */
  usersTableName: string;
  /** In-progress and recently finished matches, with a TTL on expiresAt. */
  matchesTableName: string;
  /** Completed matches, one item per player and match: written by match-completion-service, read here. */
  matchHistoryTableName: string;
  /** Finished Round the Board games, one item per player and game: written by match-completion-service, read here. */
  roundTheBoardHistoryTableName: string;
  /** Knockout tournaments, one item per tournament (spec: tournaments). Read and written here only. */
  tournamentsTableName: string;
  /** The venues tournaments are played at, one item per venue. Read and written here only. */
  venuesTableName: string;
  /** The match-completion FIFO queue's URL. The JS SDK needs a URL, not a name (D9). */
  matchCompletionQueueUrl: string;
  /** The round-the-board-complete FIFO queue's URL (spec: round-the-board). */
  roundTheBoardQueueUrl: string;
  /**
   * Cognito's userInfo endpoint, from COGNITO_DOMAIN (without https://). COGNITO_USER_INFO_URL replaces it only in the
   * full-stack browser tests (docker-compose.e2e.yaml), whose stand-in for Cognito serves plain HTTP; never set in AWS.
   */
  userInfoUrl: string;
}

/** Read once per execution environment. A missing required value fails the cold start, not a request. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    usersTableName: env.DYNAMODB_USERS_TABLE || 'users',
    matchesTableName: env.DYNAMODB_MATCHES_TABLE || 'matches',
    matchHistoryTableName: env.DYNAMODB_MATCH_HISTORY_TABLE || 'match-history',
    roundTheBoardHistoryTableName: env.DYNAMODB_ROUND_THE_BOARD_HISTORY_TABLE || 'round-the-board-history',
    tournamentsTableName: env.DYNAMODB_TOURNAMENTS_TABLE || 'tournaments',
    venuesTableName: env.DYNAMODB_VENUES_TABLE || 'venues',
    matchCompletionQueueUrl: required(env, 'MATCH_COMPLETION_QUEUE_URL'),
    roundTheBoardQueueUrl: required(env, 'ROUND_THE_BOARD_QUEUE_URL'),
    userInfoUrl: env.COGNITO_USER_INFO_URL || userInfoUrl(required(env, 'COGNITO_DOMAIN')),
  };
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value) {
    throw new Error(`${name} must be set`);
  }
  return value;
}
