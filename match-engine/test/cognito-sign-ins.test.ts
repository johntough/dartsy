import { AdminDeleteUserCommand, TooManyRequestsException, UserNotFoundException } from '@aws-sdk/client-cognito-identity-provider';
import { describe, expect, it, vi } from 'vitest';
import { CognitoSignIns } from '../src/cognito-sign-ins';

function signIns(send: (command: unknown) => Promise<unknown>, userPoolId: string | undefined = 'eu-west-2_pool') {
  return new CognitoSignIns({ send } as unknown as ConstructorParameters<typeof CognitoSignIns>[0], userPoolId);
}

describe('CognitoSignIns', () => {
  it('deletes the user from the pool by username', async () => {
    const send = vi.fn(async () => ({}));

    await signIns(send).delete('google_1');

    const [command] = send.mock.calls[0] as unknown as [AdminDeleteUserCommand];
    expect(command).toBeInstanceOf(AdminDeleteUserCommand);
    expect(command.input).toEqual({ UserPoolId: 'eu-west-2_pool', Username: 'google_1' });
  });

  it('accepts a user already deleted, and passes on any other error', async () => {
    const failing = (error: Error) => signIns(() => Promise.reject(error)).delete('google_1');

    await expect(failing(new UserNotFoundException({ message: 'gone', $metadata: {} }))).resolves.toBeUndefined();
    await expect(failing(new TooManyRequestsException({ message: 'slow down', $metadata: {} }))).rejects.toThrow('slow down');
  });

  it('does nothing without a user pool, as when run locally', async () => {
    const send = vi.fn(async () => ({}));

    await new CognitoSignIns({ send } as unknown as ConstructorParameters<typeof CognitoSignIns>[0], undefined).delete('google_1');

    expect(send).not.toHaveBeenCalled();
  });
});
