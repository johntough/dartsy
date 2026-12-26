import { hashSecret } from '@dartsy/shared/secrets';
import { describe, expect, it } from 'vitest';
import {
  PAIRING_MS,
  formatCredential,
  isSecret,
  newBoardToken,
  newPairingCode,
  parseAuthorization,
  parsePairingCode,
} from '../src/board-access';

const ID = '00000000-0000-4000-8000-00000000000a';

describe('pairing codes and tokens', () => {
  it('are random: 128 bits, good for two minutes, and 256 bits', () => {
    const [code, token] = [newPairingCode(ID, 3), newBoardToken(ID, 3)];

    expect(code).toMatchObject({ tournamentId: ID, board: 3 });
    expect(Buffer.from(code.secret, 'base64url')).toHaveLength(16);
    expect(Buffer.from(token.secret, 'base64url')).toHaveLength(32);
    expect(newPairingCode(ID, 3).secret).not.toBe(code.secret);
    expect(newBoardToken(ID, 3).secret).not.toBe(token.secret);
    expect(PAIRING_MS).toBe(120_000);
  });

  it('are read back from the text a device sends', () => {
    const [code, token] = [newPairingCode(ID, 1), newBoardToken(ID.toUpperCase(), 8)];

    expect(parsePairingCode(formatCredential(code))).toEqual(code);
    expect(parseAuthorization(`Board ${formatCredential(token)}`)).toEqual(token);
  });

  it("aren't taken for each other", () => {
    expect(parsePairingCode(formatCredential(newBoardToken(ID, 1)))).toBeUndefined();
    expect(parseAuthorization(`Board ${formatCredential(newPairingCode(ID, 1))}`)).toBeUndefined();
  });

  const secret = 'a'.repeat(43);
  it.each([
    ['no header', undefined],
    ['an empty one', ''],
    ["a user's token", `Bearer ${ID}.1.${secret}`],
    ['no scheme', `${ID}.1.${secret}`],
    ['board 0', `Board ${ID}.0.${secret}`],
    ['board 9', `Board ${ID}.9.${secret}`],
    ['board 11', `Board ${ID}.11.${secret}`],
    ['something before it', `x Board ${ID}.1.${secret}`],
    ['something after it', `Board ${ID}.1.${secret}a`],
    ['another character in the secret', `Board ${ID}.1.${'a'.repeat(42)}+`],
    ['an ID that is too short', `Board ${ID.slice(1)}.1.${secret}`],
    ['an ID with a part missing', `Board 00000000-0000-4000-00000000000a.1.${secret}`],
  ])('refuses %s', (_, header) => {
    expect(parseAuthorization(header)).toBeUndefined();
  });

  it('refuses a pairing code with anything around it', () => {
    const code = formatCredential(newPairingCode(ID, 1));
    expect(parsePairingCode(`${code}a`)).toBeUndefined();
    expect(parsePairingCode(` ${code}`)).toBeUndefined();
  });
});

describe('isSecret', () => {
  it('is true only for the secret the hash was made from', () => {
    const hash = hashSecret('secret');

    expect(hash).not.toContain('secret');
    expect(isSecret('secret', hash)).toBe(true);
    expect(isSecret('Secret', hash)).toBe(false);
    expect(isSecret(hash, hash)).toBe(false);
  });

  it("is false for a board that isn't paired, or a hash that is no hash", () => {
    expect(isSecret('secret', undefined)).toBe(false);
    expect(isSecret('secret', '')).toBe(false);
  });
});
