import { logger } from './config';
import { notFound } from '@dartsy/shared/http';
import type { ProfileUpdate } from '@dartsy/shared/match-state';
import { EMPTY_LIFETIME_STATS, type LifetimeStats, type StoredUser, type UserRepository } from './user-repository';

/** The fields used from Cognito's /oauth2/userInfo response. */
export interface CognitoUserInfo {
  email: string | null;
  name: string | null;
}

export interface UserInfoClient {
  /** Throws if Cognito doesn't answer with a user. */
  fetch(accessToken: string): Promise<CognitoUserInfo>;
}

export class UserService {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly userInfoClient: UserInfoClient,
  ) {}

  findUser(idpSubject: string): Promise<StoredUser | undefined> {
    return this.userRepository.findById(idpSubject);
  }

  /**
   * Returns the caller's user, creating it on their first sign-in. Safe to repeat: a user is only ever created once,
   * and an existing user is returned unchanged. If userInfo fails, nothing is created and the error propagates (500).
   */
  async findOrRegister(idpSubject: string, accessToken: string): Promise<StoredUser> {
    const existing = await this.userRepository.findById(idpSubject);
    if (existing !== undefined) {
      return existing;
    }

    // Access tokens don't carry name or email, so ask Cognito with the caller's own token.
    const userInfo = await this.userInfoClient.fetch(accessToken);
    const newUser = { idpSubject, email: userInfo.email, name: userInfo.name, roles: ['ROLE_USER'] };

    if (await this.userRepository.create(newUser)) {
      logger.info(`Created new user ${idpSubject}`, { event: 'user_created', subject: idpSubject });
      return { ...newUser, location: null, lifetimeStats: null, tournamentEmails: true };
    }

    // Another sign-in (e.g. a second browser tab) created this user between our read and our create.
    logger.info(`User ${idpSubject} was created by a concurrent sign-in; using the stored user`, { subject: idpSubject });
    const stored = await this.userRepository.findById(idpSubject);
    if (stored === undefined) {
      throw new Error(`User ${idpSubject} exists but could not be read`);
    }
    return stored;
  }

  /** Changes only name and location (D7). 404 if the caller hasn't registered. */
  async updateProfile(idpSubject: string, update: ProfileUpdate): Promise<void> {
    if (!(await this.userRepository.updateProfile(idpSubject, update))) {
      throw notFound(`User not found with id: ${idpSubject}`);
    }
  }

  /** 404 if the caller hasn't registered. */
  async setTournamentEmails(idpSubject: string, isOn: boolean): Promise<void> {
    if (!(await this.userRepository.setTournamentEmails(idpSubject, isOn))) {
      throw notFound(`User not found with id: ${idpSubject}`);
    }
  }

  /** All nine fields, 0 for any not recorded; all zeros for an unknown user or one with no completed match. */
  async getLifetimeStats(idpSubject: string): Promise<LifetimeStats> {
    const user = await this.userRepository.findById(idpSubject);
    return user?.lifetimeStats ?? { ...EMPTY_LIFETIME_STATS };
  }
}
