import type { Format, Result, Side, Tournament, TournamentSummary, Venue } from "@/lib/tournament";
import { normaliseKey } from "@/lib/venues";

/*
 * Tournaments for the fake match-engine (fake-match-engine.ts): a small model of match-engine's, enough to answer the
 * UI's requests as it does. The draw is made without shuffling (the names in the order given, placed by the seeding
 * template as the real draw places them), so tests know who's where. The contract test checks the real responses.
 */

export interface FakeTournament {
  tournamentId: string;
  creatorSubject: string;
  creatorName: string;
  name: string;
  venueKey: string;
  venueName: string;
  createdAt: string;
  format: Format;
  lines: (string | null)[];
  results: (Result | null)[];
  version: number;
}

function seedTemplate(size: number): number[] {
  let template = [1, 2];
  while (template.length < size) {
    const length = template.length * 2;
    template = template.flatMap((seed) => [seed, length + 1 - seed]);
  }
  return template;
}

/** The draw match-engine would make if its shuffle left the names as they are. */
export function drawInOrder(names: readonly string[]): (string | null)[] {
  let size = 2;
  while (size < names.length) size *= 2;
  let next = 0;
  return seedTemplate(size).map((seed) => (seed > names.length ? null : names[next++]!));
}

const roundStart = (round: number, size: number) => size - size / 2 ** round;

function roundName(fromEnd: number): string {
  return ["Final", "Semi-finals", "Quarter-finals"][fromEnd] ?? `Last ${2 ** (fromEnd + 1)}`;
}

function bestOf(format: Format, fromEnd: number): number {
  if (format.kind === "fixed") return format.bestOf;
  return [format.final, format.semiFinal, format.quarterFinal][fromEnd] ?? format.earlierRounds;
}

const winnerSide = (result: Result): Side => ("walkover" in result ? result.walkover : result.top > result.bottom ? "top" : "bottom");

/** The tournament as match-engine returns it, with its bracket worked out. */
export function view(tournament: FakeTournament, callerSubject: string): Tournament {
  const size = tournament.lines.length;
  const matches: Tournament["rounds"][number]["matches"] = [];
  const winnerOf = (index: number) => {
    const match = matches[index]!;
    return match.winner === null ? null : match[match.winner];
  };
  for (let index = 0; index < size - 1; index++) {
    let top: string | null;
    let bottom: string | null;
    if (index < size / 2) {
      [top, bottom] = [tournament.lines[2 * index]!, tournament.lines[2 * index + 1]!];
      if (top === null || bottom === null) {
        matches.push({ index, top, bottom, result: null, winner: top === null ? "bottom" : "top", state: "bye" });
        continue;
      }
    } else {
      let round = 1;
      while (roundStart(round + 1, size) <= index) round++;
      const feeder = roundStart(round - 1, size) + 2 * (index - roundStart(round, size));
      [top, bottom] = [winnerOf(feeder), winnerOf(feeder + 1)];
    }
    const result = tournament.results[index]!;
    matches.push(
      result === null
        ? { index, top, bottom, result, winner: null, state: top !== null && bottom !== null ? "ready" : "waiting" }
        : { index, top, bottom, result, winner: winnerSide(result), state: "played" },
    );
  }
  const rounds = Math.log2(size);
  const champion = winnerOf(size - 2);
  return {
    tournamentId: tournament.tournamentId,
    name: tournament.name,
    venueKey: tournament.venueKey,
    venueName: tournament.venueName,
    creatorName: tournament.creatorName,
    isCreator: tournament.creatorSubject === callerSubject,
    createdAt: tournament.createdAt,
    format: tournament.format,
    playerCount: tournament.lines.filter((line) => line !== null).length,
    status: champion === null ? "inProgress" : "complete",
    champion,
    version: tournament.version,
    rounds: Array.from({ length: rounds }, (_, round) => ({
      name: roundName(rounds - 1 - round),
      bestOf: bestOf(tournament.format, rounds - 1 - round),
      matches: matches.slice(roundStart(round, size), roundStart(round + 1, size)),
    })),
  };
}

/** The tournament as a list shows it. */
export function summary(tournament: FakeTournament): TournamentSummary {
  const { champion, status, playerCount } = view(tournament, "");
  return {
    tournamentId: tournament.tournamentId,
    name: tournament.name,
    venueKey: tournament.venueKey,
    venueName: tournament.venueName,
    creatorName: tournament.creatorName,
    createdAt: tournament.createdAt,
    playerCount,
    status,
    champion,
  };
}

/** A tournament someone made, for a test to seed: by default Bob's 4-player Friday Knockout at The Crown. */
export function fakeTournament(change: Partial<FakeTournament> & { players?: string[] } = {}): FakeTournament {
  const { players = ["Ann", "Bob", "Cat", "Dan"], ...rest } = change;
  const lines = rest.lines ?? drawInOrder(players);
  const venueName = rest.venueName ?? "The Crown";
  return {
    tournamentId: "00000000-0000-4000-8000-000000000001",
    creatorSubject: "sub-bob",
    creatorName: "Bob",
    name: "Friday Knockout",
    venueKey: normaliseKey(venueName),
    venueName,
    createdAt: "2026-12-11T19:00:00.000Z",
    format: { kind: "fixed", bestOf: 3 },
    results: Array(lines.length - 1).fill(null),
    version: 1,
    ...rest,
    lines,
  };
}

/** The venues the tournaments are at, as GET /venues lists them. */
export function venuesOf(tournaments: readonly FakeTournament[]): Venue[] {
  const venues = new Map<string, Venue>();
  for (const tournament of [...tournaments].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const venue = venues.get(tournament.venueKey);
    venues.set(tournament.venueKey, {
      venueKey: tournament.venueKey,
      displayName: venue?.displayName ?? tournament.venueName,
      tournamentCount: (venue?.tournamentCount ?? 0) + 1,
      lastTournamentAt: tournament.createdAt,
    });
  }
  return [...venues.values()].sort((a, b) => a.venueKey.localeCompare(b.venueKey));
}
