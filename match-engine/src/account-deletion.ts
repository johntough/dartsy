import { logger } from './config';

/*
 * Deletes a player's account, when they ask to: their finished matches and practice games, then their user (profile and
 * lifetime stats), then their sign-in, which holds their name and email too. Signing in again makes a new account.
 *
 * Every step can be repeated, so a request that fails part way is just sent again. The sign-in goes last: without it
 * the player couldn't come back to finish. Matches being played aren't deleted: they expire within a day. Tournaments
 * and leagues the player created aren't theirs alone, and stay.
 */

/** How long one request goes on deleting history: the function has 10 seconds. */
export const DELETE_BUDGET_MS = 5_000;

/** One table of a player's finished games. */
export interface PlayerHistory {
  /** Deletes some of the player's games. True if there may be more. */
  deleteSome(idpSubject: string): Promise<boolean>;
}

export interface UserRemover {
  /** Deletes the user, with their lifetime stats, if there is one. */
  delete(idpSubject: string): Promise<void>;
}

export interface SignInRemover {
  /** Deletes the player's sign-in, if there is one. */
  delete(username: string): Promise<void>;
}

export class AccountDeletionService {
  constructor(
    private readonly histories: readonly PlayerHistory[],
    private readonly users: UserRemover,
    private readonly signIns: SignInRemover,
    private readonly clock: () => number = Date.now,
  ) {}

  /** False if there's more to delete than fits in one request: the same request again carries on. */
  async delete(idpSubject: string, username: string): Promise<boolean> {
    const started = this.clock();
    for (const history of this.histories) {
      while (await history.deleteSome(idpSubject)) {
        if (this.clock() - started >= DELETE_BUDGET_MS) return false;
      }
    }
    await this.users.delete(idpSubject);
    await this.signIns.delete(username);
    logger.info(`Deleted the account of user ${idpSubject}`, { event: 'account_deleted', subject: idpSubject });
    return true;
  }
}
