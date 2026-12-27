import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { CodesError, runCodes } from '../lib/creation-codes.ts';
import { LEAGUES_TABLE_NAME, TOURNAMENT_SCORING_TABLE_NAME } from '../lib/names.ts';

/*
 * npm run codes: makes, lists and cancels the codes that let someone create a tournament or a season of a league
 * (lib/creation-codes.ts). --local is the stack in docker-compose.yaml, which dynamodb/init.sh names the tables of.
 */

const args = process.argv.slice(2);
const isLocal = args.includes('--local');
const client = new DynamoDBClient(
  isLocal
    ? { region: 'eu-west-2', endpoint: 'http://localhost:8000', credentials: { accessKeyId: 'local', secretAccessKey: 'local' } }
    : { region: 'eu-west-2' },
);

try {
  await runCodes(
    args.filter((arg) => arg !== '--local'),
    {
      client: DynamoDBDocumentClient.from(client),
      tables: {
        tournament: { tableName: isLocal ? 'tournament-scoring' : TOURNAMENT_SCORING_TABLE_NAME, partitionKey: 'tournamentId' },
        league: { tableName: isLocal ? 'leagues' : LEAGUES_TABLE_NAME, partitionKey: 'leagueId' },
      },
      print: console.log,
    },
  );
} catch (error) {
  const isExpected = error instanceof CodesError || (error as { code?: string }).code?.startsWith('ERR_PARSE_ARGS');
  console.error(isExpected ? (error as Error).message : error);
  process.exitCode = 1;
}
