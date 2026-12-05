import { readFileSync } from 'node:fs';
import type { MatchCompletionPublisher, MatchRepository } from '../src/match-service';
import { type MatchState, MatchStateSchema } from '../src/match-state';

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
