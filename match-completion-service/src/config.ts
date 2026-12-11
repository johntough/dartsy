import { Logger } from '@aws-lambda-powertools/logger';

/** The shared users table (created by dynamodb/init.sh locally, provisioned outside the app in AWS). */
export const usersTableName = process.env.DYNAMODB_USERS_TABLE ?? 'users';

/** Every completed match, kept for its player (spec: game-history). */
export const matchHistoryTableName = process.env.DYNAMODB_MATCH_HISTORY_TABLE ?? 'match-history';

/** JSON logs with the Lambda request ID. Level from POWERTOOLS_LOG_LEVEL (default INFO). */
export const logger = new Logger({ serviceName: 'match-completion-service' });
