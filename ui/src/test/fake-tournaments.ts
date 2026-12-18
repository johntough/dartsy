import type { BracketMatch, Format, Result, Side, Tournament, TournamentSummary, Venue } from "@/lib/tournament";
import type { Champion, Destination } from "@/lib/tournament-boards";
import type { MatchHistoryDetail } from "@/lib/types";
import { normaliseKey } from "@/lib/venues";

/*
 * Tournaments for the fake match-engine (fake-match-engine.ts): a small model of tournament-service's, enough to answer
 * the UI's requests as it does. The draw is made without shuffling (the names in the order given, placed by the seeding
 * template as the real draw places them), so tests know who's where. The contract test checks the real responses.
 */

export interface FakeTournament {
  tournamentId: string;
  creatorSubject: string;
  creatorName: string;
  name: string;
  venueKey: string;
  venueName: string;
  startsAt: string;
  format: Format;
  /** Until the draw is made, when `lines` is empty. */
  players?: string[];
  lines: (string | null)[];
  results: (Result | null)[];
  version: number;
  /** Absent: draw only. The rest is a scored tournament's. */
  scoring?: { startingScore: number; boardCount: number };
  /** Where each match without a result is, by its index. Worked out if it isn't given. */
  schedule?: Record<number, NonNullable<BracketMatch["schedule"]>>;
  corrected?: number[];
  /** What GET .../matches/{index}/stats answers, by index: the matches a board scored. */
  stats?: Record<number, MatchHistoryDetail>;
  /** The boards with a device. */
  paired?: Record<number, { pairedAt: string; lastSeenAt: string }>;
  /** What GET .../champion answers. */
  championStats?: Champion;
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
  const { tournamentId, name, venueKey, venueName, creatorName, startsAt, format, version } = tournament;
  const details = { tournamentId, name, venueKey, venueName, creatorName, startsAt, format, version };
  const isCreator = tournament.creatorSubject === callerSubject;
  const { scoring, schedule = {}, corrected = [], stats = {}, paired = {} } = tournament;
  const scored = {
    scoring: scoring ?? null,
    ...(scoring !== undefined && isCreator && {
      boards: Array.from({ length: scoring.boardCount }, (_, i) => {
        const device = paired[i + 1];
        return { board: i + 1, paired: device !== undefined, pairedAt: device?.pairedAt ?? null, lastSeenAt: device?.lastSeenAt ?? null };
      }),
    }),
  };
  if (tournament.players !== undefined) {
    const { players } = tournament;
    return { ...details, ...scored, isCreator, playerCount: players.length, status: "upcoming", champion: null, players, rounds: [] };
  }
  const size = tournament.lines.length;
  const matches: BracketMatch[] = [];
  const onBoards = (index: number) => ({
    schedule: schedule[index] ?? null,
    corrected: corrected.includes(index),
    hasStats: index in stats,
  });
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
        matches.push({ index, top, bottom, result: null, winner: top === null ? "bottom" : "top", state: "bye", ...onBoards(index) });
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
        ? { index, top, bottom, result, winner: null, state: top !== null && bottom !== null ? "ready" : "waiting", ...onBoards(index) }
        : { index, top, bottom, result, winner: winnerSide(result), state: "played", ...onBoards(index) },
    );
  }
  const rounds = Math.log2(size);
  const champion = winnerOf(size - 2);
  return {
    ...details,
    ...scored,
    isCreator,
    playerCount: tournament.lines.filter((line) => line !== null).length,
    status: champion === null ? "inProgress" : "complete",
    champion,
    players: [],
    rounds: Array.from({ length: rounds }, (_, round) => ({
      name: roundName(rounds - 1 - round),
      bestOf: bestOf(tournament.format, rounds - 1 - round),
      matches: matches.slice(roundStart(round, size), roundStart(round + 1, size)),
    })),
  };
}

/**
 * Puts matches that are ready on the boards that are free, as tournament-service does after every change: the first
 * match on the lowest board. Takes out those that have a result now, or whose board has closed.
 */
export function fillBoards(tournament: FakeTournament): void {
  if (tournament.scoring === undefined || tournament.players !== undefined) return;
  const schedule = (tournament.schedule ??= {});
  const ready = view(tournament, "").rounds.flatMap(({ matches }) => matches).filter(({ state }) => state === "ready");
  for (const [index, place] of Object.entries(schedule)) {
    const isClosed = place.state === "waiting" && place.board > tournament.scoring.boardCount;
    if (isClosed || !ready.some((match) => match.index === Number(index))) delete schedule[Number(index)];
  }
  for (let board = 1; board <= tournament.scoring.boardCount; board++) {
    if (Object.values(schedule).some((place) => "board" in place && place.board === board)) continue;
    const next = ready.find(({ index }) => !(index in schedule));
    if (next !== undefined) schedule[next.index] = { state: "waiting", board };
  }
}

/** PUT .../matches/{index}/schedule, for what the UI offers: a waiting match it's sent to swaps places with it. */
export function moveInSchedule(tournament: FakeTournament, index: number, to: Destination): void {
  const schedule = (tournament.schedule ??= {});
  const from = schedule[index];
  if (to === "queue") delete schedule[index];
  else if (to === "hold") schedule[index] = { state: "held" };
  else {
    const there = Object.keys(schedule).map(Number).find((other) => {
      const place = schedule[other]!;
      return "board" in place && place.board === to.board;
    });
    if (there !== undefined) {
      if (from?.state === "waiting") schedule[there] = from;
      else delete schedule[there];
    }
    schedule[index] = { state: "waiting", board: to.board };
  }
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
    startsAt: tournament.startsAt,
    playerCount,
    status,
    champion,
  };
}

/** A tournament someone made and drew, for a test to seed: by default Bob's 4-player Friday Knockout at The Crown. */
export function fakeTournament(change: Partial<FakeTournament> = {}): FakeTournament {
  const { players = ["Ann", "Bob", "Cat", "Dan"], ...rest } = change;
  const lines = rest.lines ?? drawInOrder(players);
  const venueName = rest.venueName ?? "The Crown";
  const tournament: FakeTournament = {
    tournamentId: "00000000-0000-4000-8000-000000000001",
    creatorSubject: "sub-bob",
    creatorName: "Bob",
    name: "Friday Knockout",
    venueKey: normaliseKey(venueName),
    venueName,
    startsAt: "2026-12-11T19:00:00.000Z",
    format: { kind: "fixed", bestOf: 3 },
    results: Array(lines.length - 1).fill(null),
    version: 1,
    ...rest,
    lines,
  };
  if (rest.schedule === undefined) fillBoards(tournament);
  return tournament;
}

/** The same before its draw, and by default years ahead. */
export function undrawnTournament(change: Partial<FakeTournament> = {}): FakeTournament {
  const { players = ["Dan", "Ann", "Cat", "Bob"], ...rest } = change;
  return { ...fakeTournament({ startsAt: FUTURE, ...rest }), players, lines: [], results: [], schedule: undefined };
}

/** A start that hasn't come, whenever the tests run. */
export const FUTURE = "2099-12-11T19:00:00.000Z";

/** What's in a tab of the list, in its order, as tournament-service decides it. */
export function inTab(tournaments: readonly FakeTournament[], tab: string, now = Date.now()): FakeTournament[] {
  const DAY = 24 * 60 * 60 * 1000;
  const found = tournaments.filter((tournament) => {
    const { status } = view(tournament, "");
    if (status === "complete") return tab === "results";
    const start = Date.parse(tournament.startsAt);
    if (status === "inProgress") return tab === (start <= now ? "live" : "upcoming");
    return tab === "upcoming" && start > now - DAY;
  });
  return tab === "upcoming" ? latestFirst(found).reverse() : latestFirst(found);
}

/** By start, then by ID. */
export function latestFirst(tournaments: readonly FakeTournament[]): FakeTournament[] {
  const place = (tournament: FakeTournament) => `${tournament.startsAt}#${tournament.tournamentId}`;
  return [...tournaments].sort((a, b) => (place(a) < place(b) ? 1 : -1));
}

/** The venues the tournaments are at, as GET /venues lists them. */
export function venuesOf(tournaments: readonly FakeTournament[]): Venue[] {
  const venues = new Map<string, Venue>();
  for (const tournament of latestFirst(tournaments).reverse()) {
    const venue = venues.get(tournament.venueKey);
    venues.set(tournament.venueKey, {
      venueKey: tournament.venueKey,
      displayName: venue?.displayName ?? tournament.venueName,
      tournamentCount: (venue?.tournamentCount ?? 0) + 1,
      lastTournamentAt: tournament.startsAt,
    });
  }
  return [...venues.values()].sort((a, b) => a.venueKey.localeCompare(b.venueKey));
}
