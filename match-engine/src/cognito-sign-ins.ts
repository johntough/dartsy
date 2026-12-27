import {
  AdminDeleteUserCommand,
  type CognitoIdentityProviderClient,
  UserNotFoundException,
} from '@aws-sdk/client-cognito-identity-provider';
import type { SignInRemover } from './account-deletion';
import { logger } from './config';

/**
 * The user pool's users. `userPoolId` is undefined only when run locally: that stack has no AWS credentials, and its
 * pool is the live one.
 */
export class CognitoSignIns implements SignInRemover {
  constructor(
    private readonly client: Pick<CognitoIdentityProviderClient, 'send'>,
    private readonly userPoolId: string | undefined,
  ) {}

  /** `username` is the access token's: for a Google sign-in, Cognito doesn't accept the sub in its place. */
  async delete(username: string): Promise<void> {
    if (this.userPoolId === undefined) {
      logger.warn('COGNITO_USER_POOL_ID is not set: the Cognito user is kept');
      return;
    }
    try {
      await this.client.send(new AdminDeleteUserCommand({ UserPoolId: this.userPoolId, Username: username }));
    } catch (error) {
      // Already deleted, by the same request sent twice.
      if (!(error instanceof UserNotFoundException)) throw error;
    }
  }
}
