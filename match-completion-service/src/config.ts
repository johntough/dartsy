import { Logger } from '@aws-lambda-powertools/logger';

/** The shared users table (created by dynamodb/init.sh locally, provisioned outside the app in AWS). */
export const usersTableName = process.env.DYNAMODB_USERS_TABLE ?? 'users';

/** Every completed match, kept for its player (spec: game-history). */
export const matchHistoryTableName = process.env.DYNAMODB_MATCH_HISTORY_TABLE ?? 'match-history';

/** Every finished Round the Board game, kept for its player (spec: round-the-board). */
export const roundTheBoardHistoryTableName =
  process.env.DYNAMODB_ROUND_THE_BOARD_HISTORY_TABLE ?? 'round-the-board-history';

/** Every finished Bob's 27 game, kept for its player (spec: bobs-27). */
export const bobs27HistoryTableName = process.env.DYNAMODB_BOBS_27_HISTORY_TABLE ?? 'bobs-27-history';

/** Every finished 121 Finish game, kept for its player (spec: 121-finish). */
export const finish121HistoryTableName = process.env.DYNAMODB_FINISH_121_HISTORY_TABLE ?? 'finish-121-history';

/** Every finished Cricket game, kept for its player (spec: cricket). */
export const cricketHistoryTableName = process.env.DYNAMODB_CRICKET_HISTORY_TABLE ?? 'cricket-history';

/** JSON logs with the Lambda request ID. Level from POWERTOOLS_LOG_LEVEL (default INFO). */
export const logger = new Logger({ serviceName: 'match-completion-service' });
