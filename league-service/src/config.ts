import { Logger } from '@aws-lambda-powertools/logger';

/** JSON logs with the Lambda request ID. Level from POWERTOOLS_LOG_LEVEL (default INFO). */
export const logger = new Logger({ serviceName: 'league-service' });

export interface Config {
  /** The shared users table: only a player's name is read from it. match-engine writes it. */
  usersTableName: string;
  /** Leagues, with their seasons, fixtures, results and invitations (spec: leagues). Read and written here only. */
  leaguesTableName: string;
}

/** Read once per execution environment. The defaults are the local tables (dynamodb/init.sh). */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    usersTableName: env.DYNAMODB_USERS_TABLE || 'users',
    leaguesTableName: env.DYNAMODB_LEAGUES_TABLE || 'leagues',
  };
}
