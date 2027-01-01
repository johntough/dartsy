import type { Invitation } from "@/lib/administrators";
import type { BracketMatch, Format, Result, Side, Tournament, TournamentSummary, Venue } from "@/lib/tournament";
import { type BoardCalls, toBoard } from "@/lib/board-device";
import { newMatch } from "@/lib/match-requests";
import { legsPlayed } from "@/lib/match-storage";
import type { Champion, Destination } from "@/lib/tournament-boards";
import { allRounds } from "@/lib/tournament-groups";
import type { HistoryPlayer, MatchData, MatchHistoryDetail, UserMatchState } from "@/lib/types";
import { normaliseKey } from "@/lib/venues";
import { type FakeRegistration, registrationOf } from "@/test/fake-registrations";
import { groupStageView, type FakeGroupStage, moveInGroupStage, refreshGroupStage } from "@/test/fake-groups";

/*
 * Tournaments for the fake match-engine (fake-match-engine.ts): a small model of tournament-service's, enough to answer
 * the UI's requests as it does. The draw is made without shuffling (the names in the order given, placed by the seeding
 * template as the real draw places them), so tests know who's where. The contract test checks the real responses.
 */

/** PUT /board/matches/{index}/visits, as it's kept. */
export interface FakeCurrentLeg {
  attempt: number;
  legs: { top: number; bottom: number };
  seq: number;
  starter: Side;
  visits: Record<Side, { score: number; dartsAtDouble: number }[]>;
}

export interface FakeTournament {
  tournamentId: string;
  creatorSubject: string;
  creatorName: string;
  /** Those the creator has invited. */
  others?: { adminId: string; subject: string; name: string }[];
  invitations?: (Invitation & { code: string })[];
  name: string;
  venueKey: string;
  venueName: string;
  startsAt: string;
  format: Format;
  /** Those confirmed, until the draw is made, when `lines` is empty. */
  players?: string[];
  /** Before the draw too: who registered, and a knockout's maximum (spec: tournament-registration). */
  registrations?: FakeRegistration[];
  isRegistrationOpen?: boolean;
  maxPlayers?: number;
  lines: (string | null)[];
  results: (Result | null)[];
  version: number;
  /** Absent: draw only. The rest is a scored tournament's. */
  scoring?: { startingScore: number; boardCount: number; liveViewing?: true };
  /** Where each match without a result is, by its index. Worked out if it isn't given. */
  schedule?: Record<number, NonNullable<BracketMatch["schedule"]>>;
  corrected?: number[];
  /** The leg each live match is in the middle of, as its board last sent it (tournament-live-viewing, D5). */
  currentLegs?: Record<number, FakeCurrentLeg>;
  /** What GET .../matches/{index}/stats answers, by index: the matches a board scored. */
  stats?: Record<number, MatchHistoryDetail>;
  /** The boards with a device. */
  paired?: Record<number, { pairedAt: string; lastSeenAt: string }>;
  /** The token of each board's device that paired itself, and how each match it started stands. */
  tokens?: Record<number, string>;
  played?: Record<number, MatchData>;
  /** With groups before its knockout: `results` then has every match, and `lines` is empty. Before the draw, its groups are. */
  groupStage?: FakeGroupStage;
  /** With groups only: whether anyone with the link can view it once it's drawn. */
  isPublic?: boolean;
  /** What GET /board adds for one with groups. */
  calls?: BoardCalls;
  /** What GET .../champion answers. */
  championStats?: Champion;
}

/** The code of an invitation to help run the tournament with this ID, by default a fakeTournament's. */
export const tournamentInvitationCode = (tournamentId = "00000000-0000-4000-8000-000000000001") => `${tournamentId}.${"a".repeat(43)}`;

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

/** Whether someone made a tournament, or was invited to help run it. */
export const runs = ({ creatorSubject, others = [] }: FakeTournament, subject: string) =>
  creatorSubject === subject || others.some((other) => other.subject === subject);

function manageView(tournament: FakeTournament, caller: string): Tournament["manage"] {
  if (!runs(tournament, caller)) return null;
  const { creatorSubject, creatorName, others = [], invitations = [] } = tournament;
  const isCreator = creatorSubject === caller;
  return {
    administrators: [
      { adminId: "creator", name: creatorName, isCreator: true, isYou: isCreator },
      ...others.map(({ adminId, name, subject }) => ({ adminId, name, isCreator: false, isYou: subject === caller })),
    ],
    invitations: isCreator ? invitations.map(({ invitationId, createdAt, expiresAt }) => ({ invitationId, createdAt, expiresAt })) : null,
  };
}

/** The tournament as match-engine returns it, with its bracket worked out. */
export function view(tournament: FakeTournament, callerSubject: string): Tournament {
  const { tournamentId, name, venueKey, venueName, creatorName, startsAt, format, version } = tournament;
  const registration = registrationOf(tournament, callerSubject);
  const details = { tournamentId, name, venueKey, venueName, creatorName, startsAt, format, version, registration };
  const isCreator = tournament.creatorSubject === callerSubject;
  const manage = manageView(tournament, callerSubject);
  const { scoring, schedule = {}, corrected = [], stats = {}, paired = {} } = tournament;
  const scored = {
    scoring: scoring === undefined ? null : { ...scoring, liveViewing: scoring.liveViewing === true },
    ...(scoring !== undefined && manage !== null && {
      boards: Array.from({ length: scoring.boardCount }, (_, i) => {
        const device = paired[i + 1];
        return { board: i + 1, paired: device !== undefined, pairedAt: device?.pairedAt ?? null, lastSeenAt: device?.lastSeenAt ?? null };
      }),
    }),
  };
  if (tournament.groupStage !== undefined) return { ...details, ...scored, isCreator, manage, isPublic: tournament.isPublic === true, ...groupStageView(tournament) };
  if (tournament.players !== undefined) {
    const { players } = tournament;
    return { ...details, ...scored, isCreator, manage, playerCount: registration!.placesTaken, status: "upcoming", champion: null, players, rounds: [] };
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
    manage,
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
  if (tournament.groupStage !== undefined) return refreshGroupStage(tournament);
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
  if (tournament.groupStage !== undefined) return moveInGroupStage(tournament, index, to);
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

/** What a board has to show, as GET /board answers: from where the matches are. */
export function boardView(tournament: FakeTournament, board: number): Record<string, unknown> {
  const about = { tournamentName: tournament.name, board, liveViewing: tournament.scoring!.liveViewing === true };
  const { rounds, status, groupStage } = view(tournament, "");
  const placed = Object.entries(tournament.schedule ?? {}).find(([, place]) => "board" in place && place.board === board);
  if (placed === undefined) {
    if (board > tournament.scoring!.boardCount) return { ...about, state: "closed" };
    if (status === "upcoming") return { ...about, state: "notDrawn" };
    const isLeft = rounds
      .flatMap(({ matches }) => matches)
      .some(({ state, schedule }) => state === "waiting" || (state === "ready" && (schedule === null || schedule.state === "held")));
    return { ...about, state: isLeft ? "waiting" : "allComplete" };
  }
  const matchIndex = Number(placed[0]);
  const round = allRounds({ rounds, groupStage }).find(({ matches }) => matches.some(({ index }) => index === matchIndex))!;
  const { top, bottom } = round.matches.find(({ index }) => index === matchIndex)!;
  const match = { matchIndex, top, bottom, round: round.name, bestOf: round.bestOf, startingScore: tournament.scoring!.startingScore };
  if (placed[1].state === "waiting") return { ...about, ...tournament.calls, state: "next", match };
  // The leg under way, with live viewing (tournament-live-viewing, D18). It's dropped at each leg's end.
  const leg = about.liveViewing ? tournament.currentLegs?.[matchIndex] : undefined;
  const live = { ...about, state: "live", match, matchState: tournament.played![matchIndex] };
  return leg === undefined ? live : { ...live, currentLeg: { starter: leg.starter, visits: leg.visits, seq: leg.seq } };
}

/**
 * GET .../matches/{index}/live, as tournament-service answers (tournament-live-viewing, D8); undefined for a tournament
 * without live viewing.
 */
export function liveView(tournament: FakeTournament, index: number): Record<string, unknown> | undefined {
  if (tournament.scoring?.liveViewing !== true) return undefined;
  const round = allRounds(view(tournament, "")).find(({ matches }) => matches.some((match) => match.index === index))!;
  const { top, bottom, state, schedule } = round.matches.find((match) => match.index === index)!;
  const match =
    top === null || bottom === null
      ? null
      : { matchIndex: index, top, bottom, round: round.name, bestOf: round.bestOf, startingScore: tournament.scoring.startingScore };
  if (state === "played") {
    const isScored = index in (tournament.stats ?? {}) && !(tournament.corrected ?? []).includes(index);
    return { state: "complete", board: null, match, matchState: isScored ? (tournament.played?.[index] ?? null) : null };
  }
  if (schedule?.state === "live") {
    const matchState = tournament.played![index]!;
    const leg = tournament.currentLegs?.[index];
    return {
      state: "live",
      board: schedule.board,
      match,
      attempt: Number(matchState.matchId.split(":")[2]),
      legsPlayed: matchState.initiatorUserMatchState.legsWon + matchState.challengedUserMatchState.legsWon,
      seq: leg?.seq ?? 0,
      matchState,
      currentLeg: leg === undefined ? null : { starter: leg.starter, visits: leg.visits },
    };
  }
  if (schedule?.state === "waiting") return { state: "waiting", board: schedule.board, match };
  return { state: "pending", board: null, match };
}

/** PUT /board/matches/{index}/visits: false if it isn't for the attempt and legs the board has live, or isn't newer. */
export function saveVisits(tournament: FakeTournament, board: number, index: number, leg: FakeCurrentLeg): boolean {
  const place = tournament.schedule?.[index];
  const stored = tournament.played?.[index];
  if (place?.state !== "live" || place.board !== board || stored === undefined) return false;
  const isSameLegs = place.legs?.top === leg.legs.top && place.legs?.bottom === leg.legs.bottom;
  const isNewer = (tournament.currentLegs?.[index]?.seq ?? 0) < leg.seq;
  if (Number(stored.matchId.split(":")[2]) !== leg.attempt || !isSameLegs || !isNewer) return false;
  (tournament.currentLegs ??= {})[index] = leg;
  return true;
}

/** POST /board/matches/{index}/start: false if the match isn't on the board. */
export function startOnBoard(tournament: FakeTournament, board: number, index: number, firstThrower: Side): boolean {
  const shown = boardView(tournament, board) as { state: string; match?: { matchIndex: number; top: string; bottom: string; bestOf: number; startingScore: number } };
  if (shown.match?.matchIndex !== index) return false;
  if (shown.state === "live") return true;
  const { top, bottom, bestOf: legs, startingScore: initialScore } = shown.match;
  const match = newMatch(
    `${tournament.tournamentId}:${index}:${++tournament.version}`,
    { idpSubject: "top", name: top, location: "none" },
    { initialScore, legs, player2Name: bottom, player2Subject: "bottom" },
  );
  const turn = firstThrower === "top" ? "user1_subject" : "user2_subject";
  (tournament.played ??= {})[index] = toBoard({ ...match, currentLegStarterPlayerSubject: turn, currentTurnPlayerSubject: turn });
  tournament.schedule![index] = { state: "live", board, legs: { top: 0, bottom: 0 } };
  return true;
}

/** PUT /board/matches/{index}: false if it isn't the board's to save any more. The last leg gives the result. */
export function saveOnBoard(tournament: FakeTournament, board: number, index: number, match: MatchData): boolean {
  const stored = tournament.played?.[index];
  if (stored?.matchId !== match.matchId) return false;
  if (stored.matchStatus === "COMPLETED") return true;
  const place = tournament.schedule?.[index];
  if (place?.state !== "live" || place.board !== board || legsPlayed(match) < legsPlayed(stored)) return false;
  const [top, bottom] = [match.initiatorUserMatchState, match.challengedUserMatchState];
  // As the server does, the leg just won is cleared, and so is the leg under way that viewers had.
  delete tournament.currentLegs?.[index];
  tournament.played![index] = { ...match, initiatorUserMatchState: { ...top, scores: [] }, challengedUserMatchState: { ...bottom, scores: [] } };
  place.legs = { top: top.legsWon, bottom: bottom.legsWon };
  if (match.matchStatus === "COMPLETED") {
    tournament.results[index] = place.legs;
    (tournament.stats ??= {})[index] = {
      matchId: match.matchId,
      completedAt: new Date().toISOString(),
      initialStartingScore: match.initialStartingScore,
      totalLegs: match.totalLegs,
      won: top.legsWon > bottom.legsWon,
      opponentIsBot: false,
      player: historyPlayer(top),
      opponent: historyPlayer(bottom),
      legs: match.legs,
    };
    fillBoards(tournament);
  }
  tournament.version++;
  return true;
}

function historyPlayer(player: UserMatchState): HistoryPlayer {
  return { ...player, bestLeg: player.bestLeg ?? 0 };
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
    results: Array(Math.max(lines.length - 1, 0)).fill(null),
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
