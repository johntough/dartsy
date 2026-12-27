import { PutCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { beforeEach, describe, expect, it } from 'vitest';
import { hashCode } from '../../shared/src/creation-codes.ts';
import { CodesError, runCodes } from '../lib/creation-codes.ts';

/** One table, answering one item a page. */
let items: Record<string, unknown>[];
let printed: string[];
let expectedTable: object;
const NOW = new Date('2026-12-27T12:00:00.000Z');

const client = {
  async send(command: unknown) {
    if (command instanceof PutCommand) {
      items.push(command.input.Item!);
    } else if (command instanceof QueryCommand) {
      expect(command.input).toMatchObject(expectedTable);
      const at = (command.input.ExclusiveStartKey?.at as number | undefined) ?? 0;
      return { Items: items.slice(at, at + 1), LastEvaluatedKey: at + 1 < items.length ? { at: at + 1 } : undefined };
    } else if (command instanceof UpdateCommand) {
      const item = items.find(({ itemKey }) => itemKey === command.input.Key!.itemKey)!;
      item.cancelledAt = command.input.ExpressionAttributeValues![':now'];
    }
    return {};
  },
} as unknown as Parameters<typeof runCodes>[1]['client'];

const tables = {
  tournament: { tableName: 'scoring', partitionKey: 'tournamentId' },
  league: { tableName: 'leagues', partitionKey: 'leagueId' },
};
const run = (...args: string[]) =>
  runCodes(args, { client, tables, print: (line) => printed.push(line), now: NOW });

beforeEach(() => {
  items = [];
  printed = [];
  expectedTable = { TableName: 'scoring', ExpressionAttributeNames: { '#partition': 'tournamentId' } };
});

describe('npm run codes', () => {
  it('makes codes that work, showing each once and storing only its hash', async () => {
    await run('create', 'tournament', '--count', '2', '--note', ' The Crown ');
    const [heading, ...codes] = printed;
    expect(heading).toContain('For The Crown, each for one tournament, to be used by 2027-01-27');
    expect(codes).toHaveLength(2);
    expect(items).toEqual(
      codes.map((code) => ({
        tournamentId: 'CODES',
        itemKey: `CODE#${hashCode(code, 'tournament')}`,
        kind: 'tournament',
        note: 'The Crown',
        createdAt: '2026-12-27T12:00:00.000Z',
        validUntil: '2027-01-27T12:00:00.000Z',
      })),
    );
    for (const code of codes) expect(JSON.stringify(items)).not.toContain(code);
  });

  it("lists each one's state and what it's for, and cancels one", async () => {
    await run('list', 'tournament');
    expect(printed).toEqual(['No codes yet.']);
    for (const note of ['Unused', 'Used', 'Old']) await run('create', 'tournament', '--note', note);
    Object.assign(items[1]!, { usedAt: '2026-12-28T00:00:00.000Z', usedFor: 't1' });
    Object.assign(items[2]!, { validUntil: '2026-12-27T12:00:00.000Z' });
    const id = (index: number) => Buffer.from((items[index]!.itemKey as string).slice(5), 'base64url').toString('hex').slice(0, 8);

    printed = [];
    await run('list', 'tournament');
    expect(printed).toEqual([
      `${id(0)}  2026-12-27  unused, until 2027-01-27  Unused`,
      `${id(1)}  2026-12-27  used 2026-12-28 for t1  Used`,
      `${id(2)}  2026-12-27  expired 2026-12-27  Old`,
    ]);

    await run('cancel', 'tournament', id(0));
    expect(items[0]).toMatchObject({ cancelledAt: '2026-12-27T12:00:00.000Z' });
    await expect(run('cancel', 'tournament', id(0))).rejects.toThrow('cancelled 2026-12-27');
    await expect(run('cancel', 'tournament', id(1))).rejects.toThrow('used 2026-12-28');
    await expect(run('cancel', 'tournament', 'nothing!')).rejects.toThrow('No code has the ID');
  });

  it("makes and lists a league's codes in the leagues table", async () => {
    expectedTable = { TableName: 'leagues', ExpressionAttributeNames: { '#partition': 'leagueId' } };
    await run('create', 'league', '--note', 'EWDL');
    expect(printed[0]).toContain('each for one league and its first season, or a later season, to be used by');
    expect(items).toMatchObject([{ leagueId: 'CODES', itemKey: `CODE#${hashCode(printed[1]!, 'league')}`, kind: 'league' }]);
    await run('list', 'league');
    expect(printed.at(-1)).toContain('unused, until 2027-01-27  EWDL');
  });

  it.each([
    [[]],
    [['create', 'venue', '--note', 'x']],
    [['make', 'tournament']],
    [['cancel', 'tournament']],
    [['create', 'tournament']],
    [['create', 'tournament', '--note', 'x', '--count', '0']],
    [['create', 'tournament', '--note', 'x', '--count', '101']],
    [['create', 'tournament', '--note', 'x', '--count', 'two']],
  ])('refuses %j', async (args) => {
    await expect(run(...args)).rejects.toThrow(CodesError);
    expect(items).toEqual([]);
  });
});
