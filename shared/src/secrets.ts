import { createHash, randomBytes } from 'node:crypto';

/*
 * Secrets given out once, such as a board's token or an invitation's code. Only a hash is stored, and the secret is never
 * logged. Plain SHA-256 is enough, as they're random: there's nothing to guess.
 */

/** `bytes` random bytes, as text that needs no escaping in a URL. */
export function newSecret(bytes: number): string {
  return randomBytes(bytes).toString('base64url');
}

export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('base64url');
}
