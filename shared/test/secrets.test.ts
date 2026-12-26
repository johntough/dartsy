import { describe, expect, it } from 'vitest';
import { hashSecret, newSecret } from '../src/secrets';

describe('secrets', () => {
  it('are random, of the length asked for, in characters safe in a URL', () => {
    expect(Buffer.from(newSecret(16), 'base64url')).toHaveLength(16);
    expect(newSecret(32)).toMatch(/^[\w-]{43}$/);
    expect(newSecret(32)).not.toBe(newSecret(32));
  });

  // Changing how they're hashed would lock out every paired board, and break every invitation.
  it('are hashed with SHA-256', () => {
    expect(hashSecret('abc')).toBe('ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0');
  });
});
