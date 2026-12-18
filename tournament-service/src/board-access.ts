import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/*
 * How a device proves which board it scores (spec: tournament-board-scoring, D4). Its organiser shows a pairing code as
 * a QR code, good once and for two minutes, which the device swaps for a token of its own. Both are
 * "<tournamentId>.<board>.<secret>": the first two parts find the board's item, and the secret is checked against the
 * hash kept there. Only hashes are stored, and neither secret is ever logged. Plain SHA-256 is enough, as the secrets
 * are random: there's nothing to guess.
 */

/** How long a pairing code lasts. */
export const PAIRING_MS = 2 * 60 * 1000;

const CODE_BYTES = 16;
const TOKEN_BYTES = 32;

export interface BoardCredential {
  tournamentId: string;
  board: number;
  secret: string;
}

export function newPairingCode(tournamentId: string, board: number): BoardCredential {
  return { tournamentId, board, secret: randomBytes(CODE_BYTES).toString('base64url') };
}

export function newBoardToken(tournamentId: string, board: number): BoardCredential {
  return { tournamentId, board, secret: randomBytes(TOKEN_BYTES).toString('base64url') };
}

export function formatCredential({ tournamentId, board, secret }: BoardCredential): string {
  return `${tournamentId}.${board}.${secret}`;
}

const UUID = '[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}';
// The lengths of 16 and 32 bytes in base64url, so one is never taken for the other.
const PAIRING = new RegExp(`^(${UUID})\\.([1-8])\\.([\\w-]{22})$`);
const AUTHORIZATION = new RegExp(`^Board (${UUID})\\.([1-8])\\.([\\w-]{43})$`);

/** A pairing code as sent by a device. Undefined if it can't be one: refused without a read. */
export function parsePairingCode(text: string): BoardCredential | undefined {
  return toCredential(PAIRING.exec(text));
}

/** The token in "Authorization: Board <token>". Undefined for anything else, such as a user's bearer token. */
export function parseAuthorization(header: string | undefined): BoardCredential | undefined {
  return toCredential(AUTHORIZATION.exec(header ?? ''));
}

function toCredential(match: RegExpExecArray | null): BoardCredential | undefined {
  if (match === null) return undefined;
  const [, tournamentId, board, secret] = match;
  return { tournamentId: tournamentId!, board: Number(board), secret: secret! };
}

export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('base64url');
}

/** Whether a secret is the one a stored hash was made from. Never if there's no hash: the board isn't paired. */
export function isSecret(secret: string, storedHash: string | undefined): boolean {
  if (storedHash === undefined) return false;
  const [given, stored] = [Buffer.from(hashSecret(secret)), Buffer.from(storedHash)];
  return given.length === stored.length && timingSafeEqual(given, stored);
}
