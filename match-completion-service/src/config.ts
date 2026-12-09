import { Logger } from '@aws-lambda-powertools/logger';

/** The shared users table (created by dynamodb/init.sh locally, provisioned outside the app in AWS). */
export const usersTableName = process.env.DYNAMODB_USERS_TABLE ?? 'users';

/** JSON logs with the Lambda request ID. Level from POWERTOOLS_LOG_LEVEL (default INFO). */
export const logger = new Logger({ serviceName: 'match-completion-service' });
