/**
 * Physical names shared between stacks. The stacks build ARNs from these rather than referencing each other's
 * constructs, so no CloudFormation exports tie them together: either can be changed or redeployed on its own. Every
 * resource here was first created by hand with the AWS CLI and adopted with `cdk import`, so these names are fixed.
 */
export const USERS_TABLE_NAME = 'dartsy-users';
export const MATCHES_TABLE_NAME = 'dartsy-matches';
export const MATCH_COMPLETION_QUEUE_NAME = 'dartsy-match-completion.fifo';
export const MATCH_COMPLETION_DLQ_NAME = 'dartsy-match-completion-dlq.fifo';
export const MATCH_COMPLETION_FUNCTION_NAME = 'dartsy-match-completion';
export const MATCH_ENGINE_FUNCTION_NAME = 'dartsy-match-engine';
