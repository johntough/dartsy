import { parseArgs } from 'node:util';
import { type DynamoDBDocumentClient, PutCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import {
  CODES_PARTITION,
  CODE_DAYS,
  type CodeKind,
  type StoredCode,
  codeKey,
  hashCode,
  isUsable,
  newCode,
} from '../../shared/src/creation-codes.ts';

/*
 * Making, listing and cancelling the codes that let someone create a tournament or a season of a league (spec:
 * creation-codes, D8-D10). Run by hand (scripts/creation-codes.ts): there's no other way to make one.
 */

export const USAGE = `npm run codes -- create tournament --note "Who they're for" [--count 5]
npm run codes -- list tournament
npm run codes -- cancel tournament <ID from the list>

A league code creates a league and its first season, or a later season of one: the same with "league".

Uses your AWS credentials, or the local stack's DynamoDB with --local.`;

const MAKES: Record<CodeKind, string> = { tournament: 'one tournament', league: 'one league and its first season, or a later season' };

export const MAX_COUNT = 100;
/** Enough of a code's hash to tell it apart, to cancel it by. In hex, as base64url can start with a dash, like an option. */
const idOf = (itemKey: string) => Buffer.from(itemKey.slice(codeKey('').length), 'base64url').toString('hex').slice(0, 8);
const DAY_MS = 24 * 60 * 60 * 1000;

/** What was asked for can't be done: its message is all there is to say. */
export class CodesError extends Error {}

export interface CodesOptions {
  client: Pick<DynamoDBDocumentClient, 'send'>;
  /** The table each kind's codes are in, with the name of its partition key. */
  tables: Record<CodeKind, { tableName: string; partitionKey: string }>;
  print: (line: string) => void;
  now?: Date;
}

export async function runCodes(args: string[], { client, tables, print, now = new Date() }: CodesOptions): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { note: { type: 'string' }, count: { type: 'string', default: '1' } },
  });
  const [command, kind, id] = positionals;
  const table = Object.entries(tables).find(([name]) => name === kind)?.[1];
  if (table === undefined) throw new CodesError(USAGE);
  const { tableName, partitionKey } = table;
  const keyOf = (codeHash: string) => ({ [partitionKey]: CODES_PARTITION, itemKey: codeKey(codeHash) });

  const readAll = async () => {
    const codes: (StoredCode & { id: string; itemKey: string })[] = [];
    let from: Record<string, unknown> | undefined;
    do {
      const page = await client.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: '#partition = :codes',
          ExpressionAttributeNames: { '#partition': partitionKey },
          ExpressionAttributeValues: { ':codes': CODES_PARTITION },
          ExclusiveStartKey: from,
        }),
      );
      for (const item of (page.Items ?? []) as (StoredCode & { itemKey: string })[]) {
        codes.push({ ...item, id: idOf(item.itemKey) });
      }
      from = page.LastEvaluatedKey;
    } while (from !== undefined);
    return codes.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  };

  if (command === 'create') {
    const note = values.note?.trim() ?? '';
    const count = Number(values.count);
    if (note === '') throw new CodesError('Say who the codes are for: --note "The Crown"');
    if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) throw new CodesError(`--count is from 1 to ${MAX_COUNT}`);
    const stored: StoredCode = {
      kind: kind as CodeKind,
      note,
      createdAt: now.toISOString(),
      validUntil: new Date(now.getTime() + CODE_DAYS * DAY_MS).toISOString(),
    };
    print(`For ${note}, each for ${MAKES[stored.kind]}, to be used by ${stored.validUntil.slice(0, 10)}. They can't be shown again:`);
    for (let made = 0; made < count; made++) {
      const code = newCode(stored.kind);
      await client.send(
        new PutCommand({
          TableName: tableName,
          Item: { ...keyOf(hashCode(code, stored.kind)!), ...stored },
          ConditionExpression: 'attribute_not_exists(itemKey)',
        }),
      );
      // Only once it's stored, so every code that's printed works.
      print(code);
    }
  } else if (command === 'list') {
    const codes = await readAll();
    if (codes.length === 0) print('No codes yet.');
    for (const code of codes) print([code.id, code.createdAt.slice(0, 10), stateOf(code, now), code.note].join('  '));
  } else if (command === 'cancel' && id !== undefined) {
    const found = (await readAll()).filter((code) => code.id === id);
    if (found.length !== 1) throw new CodesError(`No code has the ID ${id}. Find it with: list ${kind}`);
    const [code] = found;
    if (!isUsable(code, now.toISOString())) throw new CodesError(`It can't be used anyway: ${stateOf(code!, now)}`);
    await client.send(
      new UpdateCommand({
        TableName: tableName,
        Key: { [partitionKey]: CODES_PARTITION, itemKey: code!.itemKey },
        UpdateExpression: 'SET cancelledAt = :now',
        // Used since it was read.
        ConditionExpression: 'attribute_exists(itemKey) AND attribute_not_exists(usedAt)',
        ExpressionAttributeValues: { ':now': now.toISOString() },
      }),
    );
    print(`Cancelled: ${code!.note}`);
  } else {
    throw new CodesError(USAGE);
  }
}

function stateOf({ usedAt, usedFor, cancelledAt, validUntil }: StoredCode, now: Date): string {
  if (usedAt !== undefined) return `used ${usedAt.slice(0, 10)} for ${usedFor}`;
  if (cancelledAt !== undefined) return `cancelled ${cancelledAt.slice(0, 10)}`;
  return `${validUntil > now.toISOString() ? 'unused, until' : 'expired'} ${validUntil.slice(0, 10)}`;
}
