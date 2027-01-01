/**
 * Physical names shared between stacks. The stacks build ARNs from these rather than referencing each other's
 * constructs, so no CloudFormation exports tie them together: either can be changed or redeployed on its own. Every
 * resource here was first created by hand with the AWS CLI and adopted with `cdk import`, so these names are fixed.
 */
export const USERS_TABLE_NAME = 'dartsy-users';
export const MATCHES_TABLE_NAME = 'dartsy-matches';
/** Created by CDK (not imported), unlike the resources above. */
export const MATCH_HISTORY_TABLE_NAME = 'dartsy-match-history';
/**
 * The match history table's local secondary index: a user's matches by completedAt. match-engine queries it by this
 * name (match-engine/src/match-history-repository.ts); kept in step by hand, as the infra tests check.
 */
export const MATCH_HISTORY_INDEX_NAME = 'byCompletedAt';
export const MATCH_COMPLETION_QUEUE_NAME = 'dartsy-match-completion.fifo';
export const MATCH_COMPLETION_DLQ_NAME = 'dartsy-match-completion-dlq.fifo';
export const MATCH_COMPLETION_FUNCTION_NAME = 'dartsy-match-completion';
export const MATCH_ENGINE_FUNCTION_NAME = 'dartsy-match-engine';
/** Created by CDK (not imported). */
export const TOURNAMENT_SERVICE_FUNCTION_NAME = 'dartsy-tournament-service';
/** Emails to players (spec: tournament-registration, D27), from tournament-service to a function that sends them. */
export const TOURNAMENT_EMAILS_FUNCTION_NAME = 'dartsy-tournament-emails';
export const TOURNAMENT_EMAILS_QUEUE_NAME = 'dartsy-tournament-emails.fifo';
export const TOURNAMENT_EMAILS_DLQ_NAME = 'dartsy-tournament-emails-dlq.fifo';
/** Verified in SES by hand, with its DKIM records in Route 53. */
export const EMAIL_DOMAIN = 'dartsy.co.uk';

// Round the Board (spec: round-the-board). Created by CDK, like the match history table.
export const ROUND_THE_BOARD_HISTORY_TABLE_NAME = 'dartsy-round-the-board-history';
/**
 * The Round the Board history table's local secondary index: a user's games by completedAt. match-engine queries it by
 * this name (match-engine/src/round-the-board-history-repository.ts): keep the two in step by hand.
 */
export const ROUND_THE_BOARD_HISTORY_INDEX_NAME = 'byCompletedAt';
export const ROUND_THE_BOARD_QUEUE_NAME = 'dartsy-round-the-board-complete.fifo';
export const ROUND_THE_BOARD_DLQ_NAME = 'dartsy-round-the-board-complete-dlq.fifo';
export const ROUND_THE_BOARD_FUNCTION_NAME = 'dartsy-round-the-board-completion';

/** Bob's 27 (spec: bobs-27), keyed and indexed as Round the Board's. Its games use Round the Board's queue and function. */
export const BOBS_27_HISTORY_TABLE_NAME = 'dartsy-bobs-27-history';
export const BOBS_27_HISTORY_INDEX_NAME = 'byCompletedAt';

/** 121 Finish (spec: 121-finish): the same again. */
export const FINISH_121_HISTORY_TABLE_NAME = 'dartsy-finish-121-history';
export const FINISH_121_HISTORY_INDEX_NAME = 'byCompletedAt';

/** Cricket (spec: cricket): the same again. */
export const CRICKET_HISTORY_TABLE_NAME = 'dartsy-cricket-history';
export const CRICKET_HISTORY_INDEX_NAME = 'byCompletedAt';

// Tournaments (spec: tournaments). Created by CDK. tournament-service queries the indexes by these names
// (tournament-service/src/tournament-repository.ts): keep the two in step by hand.
export const TOURNAMENTS_TABLE_NAME = 'dartsy-tournaments';
export const TOURNAMENTS_BY_STATUS_INDEX_NAME = 'byStatus';
export const TOURNAMENTS_BY_VENUE_STARTS_AT_INDEX_NAME = 'byVenueStartsAt';
export const TOURNAMENTS_BY_CREATOR_INDEX_NAME = 'byCreator';
export const VENUES_TABLE_NAME = 'dartsy-venues';
/** Boards and the matches scored on them (spec: tournament-board-scoring, D3). */
export const TOURNAMENT_SCORING_TABLE_NAME = 'dartsy-tournament-scoring';
/**
 * Live viewing's Event API and its one namespace (spec: tournament-live-viewing, D1). Created by CDK. Channels are
 * /live/<tournamentId>/<matchIndex>: tournament-service publishes to them (src/appsync-publisher.ts).
 */
export const LIVE_EVENTS_API_NAME = 'dartsy-live';
export const LIVE_CHANNEL_NAMESPACE = 'live';

// Leagues (spec: leagues). Created by CDK. league-service queries the indexes by these names: keep the two in step by
// hand.
export const LEAGUE_SERVICE_FUNCTION_NAME = 'dartsy-league-service';
export const LEAGUES_TABLE_NAME = 'dartsy-leagues';
export const LEAGUES_BY_LISTING_INDEX_NAME = 'byListing';
export const LEAGUES_BY_ADMINISTRATOR_INDEX_NAME = 'byAdministrator';

// Monitoring (MonitoringStack): the topic alarms notify, and the two dashboards.
export const ALARM_TOPIC_NAME = 'dartsy-alarms';
export const HEALTH_DASHBOARD_NAME = 'Dartsy-Health';
export const USAGE_DASHBOARD_NAME = 'Dartsy-Usage';
