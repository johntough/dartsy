import { Logger } from '@aws-lambda-powertools/logger';

/** JSON logs with the Lambda request ID. Level from POWERTOOLS_LOG_LEVEL (default INFO). */
export const logger = new Logger({ serviceName: 'tournament-service' });

export interface Config {
  /** The shared users table: only a creator's name is read from it. match-engine writes it. */
  usersTableName: string;
  /** Knockout tournaments, one item per tournament (spec: tournaments). Read and written here only. */
  tournamentsTableName: string;
  /** The venues tournaments are played at, one item per venue. Read and written here only. */
  venuesTableName: string;
  /** Each scored tournament's boards and matches (spec: tournament-board-scoring, D3). Read and written here only. */
  tournamentScoringTableName: string;
  /**
   * The Event API that live-viewing tournaments publish to (spec: tournament-live-viewing, D1, D9): its HTTP host, or
   * null where there's none (locally and in the e2e stack, D14), and nothing is published.
   */
  liveEventsHttpDns: string | null;
  /** The queue of emails to players (spec: tournament-registration, D27), or null where none are sent, as locally. */
  tournamentEmailsQueueUrl: string | null;
  /** For the email function only: who the emails are from, where replies go, and the site they link to. */
  emailFrom: string;
  emailReplyTo: string;
  appUrl: string;
  region: string;
}

/** Read once per execution environment. The defaults are the local tables (dynamodb/init.sh). */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    usersTableName: env.DYNAMODB_USERS_TABLE || 'users',
    tournamentsTableName: env.DYNAMODB_TOURNAMENTS_TABLE || 'tournaments',
    venuesTableName: env.DYNAMODB_VENUES_TABLE || 'venues',
    tournamentScoringTableName: env.DYNAMODB_TOURNAMENT_SCORING_TABLE || 'tournament-scoring',
    liveEventsHttpDns: env.LIVE_EVENTS_HTTP_DNS || null,
    tournamentEmailsQueueUrl: env.TOURNAMENT_EMAILS_QUEUE_URL || null,
    emailFrom: env.EMAIL_FROM || 'Dartsy <notifications@dartsy.co.uk>',
    emailReplyTo: env.EMAIL_REPLY_TO || 'info@dartsy.co.uk',
    appUrl: env.APP_URL || 'http://localhost:3000',
    region: env.AWS_REGION || 'eu-west-2',
  };
}
