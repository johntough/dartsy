import { Logger } from '@aws-lambda-powertools/logger';

/** JSON logs with the Lambda request ID. Level from POWERTOOLS_LOG_LEVEL (default INFO). */
export const logger = new Logger({ serviceName: 'match-engine' });
