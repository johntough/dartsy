import { describe, expect, it } from 'vitest';
import { CODES_PARTITION, type StoredCode, codeKey, hashCode, isUsable, newCode, useCode } from '../src/creation-codes';

describe('newCode', () => {
  it('is its kind, then 12 characters that are hard to misread, never the same twice', () => {
    expect(newCode('tournament')).toMatch(/^T(-[0-9A-HJKMNP-TV-Z]{4}){3}$/);
    expect(newCode('league')).toMatch(/^L(-[0-9A-HJKMNP-TV-Z]{4}){3}$/);
    expect(new Set(Array.from({ length: 100 }, () => newCode('league'))).size).toBe(100);
  });

  it('uses every character', () => {
    const used = new Set(Array.from({ length: 200 }, () => newCode('tournament').slice(2).replaceAll('-', '')).join(''));
    expect(used.size).toBe(32);
  });

  it('can be read back', () => {
    for (let n = 0; n < 50; n++) expect(hashCode(newCode('league'), 'league')).toBeDefined();
  });
});

describe('hashCode', () => {
  const CODE = 'T-7K4M-Q20P-91WD';
  const hash = hashCode(CODE, 'tournament');

  it('ignores capitals, spaces and dashes, and reads a letter that is never used as the digit it looks like', () => {
    expect(hash).toMatch(/^[\w-]{43}$/);
    for (const typed of ['t7k4mq20p91wd', '  T 7K4M Q20P 91WD ', 't-7k4m-q2op-9iwd', 'T-7K4M-Q2OP-9LWD']) {
      expect(hashCode(typed, 'tournament'), typed).toBe(hash);
    }
  });

  it('is only for a code of its own kind', () => {
    expect(hashCode(CODE, 'league')).toBeUndefined();
    const league = hashCode('L-7K4M-Q20P-91WD', 'league');
    expect(league).toBeDefined();
    expect(league).not.toBe(hash);
    expect(hashCode('L-7K4M-Q20P-91WD', 'tournament')).toBeUndefined();
  });

  it.each(['', 'T', 'T-7K4M-Q20P-91W', 'T-7K4M-Q20P-91WDD', 'T-7K4M-Q20P-91WU', 'T-7K4M-Q20P-91W!', '7K4M-Q20P-91WD'])('refuses %j', (typed) => {
    expect(hashCode(typed, 'tournament')).toBeUndefined();
  });
});

describe('isUsable', () => {
  const NOW = '2026-12-27T12:00:00.000Z';
  const code: StoredCode = { kind: 'league', note: 'The Crown', createdAt: '2026-12-01T00:00:00.000Z', validUntil: '2026-12-27T12:00:00.001Z' };

  it('is until it expires, is used or is cancelled', () => {
    expect(isUsable(code, NOW)).toBe(true);
    expect(isUsable({ ...code, validUntil: NOW }, NOW)).toBe(false);
    expect(isUsable({ ...code, usedAt: NOW, usedFor: 'l1' }, NOW)).toBe(false);
    expect(isUsable({ ...code, cancelledAt: NOW }, NOW)).toBe(false);
    expect(isUsable(undefined, NOW)).toBe(false);
  });
});

it('says how a code is stored and used', () => {
  expect([CODES_PARTITION, codeKey('abc')]).toEqual(['CODES', 'CODE#abc']);
  expect(useCode('t1', 'now').ExpressionAttributeValues).toEqual({ ':now': 'now', ':usedFor': 't1' });
});
