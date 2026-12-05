import { readFileSync } from 'node:fs';
import type { MatchCompletionPublisher, MatchRepository } from '../src/match-service';
import { type MatchState, MatchStateSchema, type ProfileUpdate } from '../src/match-state';
import type { NewUser, StoredUser, UserRepository } from '../src/user-repository';
import type { CognitoUserInfo, UserInfoClient } from '../src/user-service';

/** Raw JSON text of a file in test/fixtures. */
export function fixtureText(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
}

/** A fixture as plain JSON, to change before sending or parsing. */
export function fixtureJson(name: string): Record<string, any> {
  return JSON.parse(fixtureText(name));
}

/** A parsed match from stored-match.json, with optional changes. */
export function storedMatch(change: (json: Record<string, any>) => void = () => {}): MatchState {
  const json = fixtureJson('stored-match.json');
  change(json);
  return MatchStateSchema.parse(json);
}

/** An in-memory matches table. Saves are deep copies, so later changes to a saved object don't leak in. */
export class FakeMatchRepository implements MatchRepository {
  readonly matches = new Map<string, MatchState>();
  readonly saved: MatchState[] = [];

  async findById(matchId: string): Promise<MatchState | undefined> {
    const match = this.matches.get(matchId);
    return match === undefined ? undefined : structuredClone(match);
  }

  async save(matchState: MatchState): Promise<void> {
    const copy = structuredClone(matchState);
    this.saved.push(copy);
    this.matches.set(copy.matchId!, copy);
  }
}

export class FakePublisher implements MatchCompletionPublisher {
  readonly published: MatchState[] = [];

  async publishMatchComplete(matchState: MatchState): Promise<void> {
    this.published.push(structuredClone(matchState));
  }
}

/** An in-memory users table with the same rules as DynamoDbUserRepository. */
export class FakeUserRepository implements UserRepository {
  readonly users = new Map<string, StoredUser>();
  readonly created: NewUser[] = [];
  findByIdCalls = 0;
  /** Set to simulate a concurrent sign-in creating the user between our read and our create. */
  createdConcurrently: StoredUser | undefined;

  async findById(idpSubject: string): Promise<StoredUser | undefined> {
    this.findByIdCalls++;
    const user = this.users.get(idpSubject);
    return user === undefined ? undefined : structuredClone(user);
  }

  async create(user: NewUser): Promise<boolean> {
    if (this.createdConcurrently !== undefined) {
      this.users.set(user.idpSubject, this.createdConcurrently);
      this.createdConcurrently = undefined;
    }
    if (this.users.has(user.idpSubject)) {
      return false;
    }
    this.created.push(structuredClone(user));
    this.users.set(user.idpSubject, { ...user, location: null, lifetimeStats: null });
    return true;
  }

  async updateProfile(idpSubject: string, update: ProfileUpdate): Promise<boolean> {
    const user = this.users.get(idpSubject);
    if (user === undefined) {
      return false;
    }
    this.users.set(idpSubject, { ...user, name: update.name, location: update.location });
    return true;
  }
}

/** Answers with the given user info, or fails if none is set; records the tokens it was called with. */
export class FakeUserInfoClient implements UserInfoClient {
  readonly tokens: string[] = [];
  constructor(public info: CognitoUserInfo | undefined = { email: 'alice@example.com', name: 'Alice' }) {}

  async fetch(accessToken: string): Promise<CognitoUserInfo> {
    this.tokens.push(accessToken);
    if (this.info === undefined) {
      throw new Error('userInfo unavailable');
    }
    return this.info;
  }
}
