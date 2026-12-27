import { randomBytes } from 'node:crypto';
import { hashSecret } from './secrets';

/*
 * The codes that let someone create one tournament, or one season of a league (spec: creation-codes). Made only by
 * infra/scripts/creation-codes.ts, which imports this too, so it imports nothing that needs installing.
 *
 * Each kind's are kept in the table of the service that uses them, under one partition key: using a code is then part of
 * the transaction that creates something with it.
 */

export type CodeKind = 'tournament' | 'league';

const LETTERS: Record<CodeKind, string> = { tournament: 'T', league: 'L' };

/** Crockford's base 32: no I, L, O or U, which are read as something else. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const LENGTH = 12;
/** How long a code can be used for, from when it's made (D4). */
export const CODE_DAYS = 31;

/** A new code, as it's given out: "T-7K4M-Q2XP-9RWD". */
export function newCode(kind: CodeKind): string {
  // 256 is a multiple of 32, so every character is as likely.
  const characters = Array.from(randomBytes(LENGTH), (byte) => ALPHABET[byte % ALPHABET.length]).join('');
  return [LETTERS[kind], ...characters.match(/.{4}/g)!].join('-');
}

/**
 * The hash a code is stored under, or undefined for something that can't be a code of this kind. Capitals, spaces and
 * dashes don't matter, and a letter that isn't used is read as the digit it looks like (D3).
 */
export function hashCode(typed: string, kind: CodeKind): string | undefined {
  const plain = typed.toUpperCase().replace(/[\s-]/g, '');
  if (!plain.startsWith(LETTERS[kind])) return undefined;
  const characters = plain.slice(1).replaceAll('O', '0').replace(/[IL]/g, '1');
  const isCode = characters.length === LENGTH && [...characters].every((character) => ALPHABET.includes(character));
  return isCode ? hashSecret(LETTERS[kind] + characters) : undefined;
}

/** The partition key of a table's codes. */
export const CODES_PARTITION = 'CODES';

/** The sort key (itemKey) of a code. */
export const codeKey = (codeHash: string) => `CODE#${codeHash}`;

/** A code as stored, without its keys. All instants are as Date.toISOString has them, so they sort as text. */
export interface StoredCode {
  kind: CodeKind;
  /** Who it's for. */
  note: string;
  createdAt: string;
  validUntil: string;
  usedAt?: string;
  /** The ID of what was made with it. */
  usedFor?: string;
  cancelledAt?: string;
}

/** Whether a code can be used at `now`, an instant. useCode's condition says the same. */
export function isUsable(code: StoredCode | undefined, now: string): boolean {
  return code !== undefined && code.usedAt === undefined && code.cancelledAt === undefined && code.validUntil > now;
}

/** The parts of a DynamoDB Update that uses a code, if it still can be: put it in the transaction that creates `usedFor`. */
export function useCode(usedFor: string, now: string) {
  return {
    UpdateExpression: 'SET usedAt = :now, usedFor = :usedFor',
    // Of a code that isn't there, validUntil isn't later than anything, so the update can't make one.
    ConditionExpression: 'validUntil > :now AND attribute_not_exists(usedAt) AND attribute_not_exists(cancelledAt)',
    ExpressionAttributeValues: { ':now': now, ':usedFor': usedFor },
  };
}
