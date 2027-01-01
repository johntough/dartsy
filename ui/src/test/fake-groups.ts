import { chooseMarker, moveInGroups, refreshGroups } from "../../../tournament-service/src/group-schedule";
import { dealGroups, ORDER_OF_PLAY } from "../../../tournament-service/src/group-draw";
import { fits, type GroupSettings, type GroupStage, knockoutSize, MIN_GROUP_PLAYERS, planFor, undrawnStage } from "../../../tournament-service/src/group-setup";
import { PublicChampionSchema, PublicMatchDetailSchema, PublicTournamentSchema, requirePublic } from "../../../tournament-service/src/tournament-public";
import type { Scoring } from "../../../tournament-service/src/tournament-bracket";
import { type GroupTournament, groupsOf, hasKnockoutStarted } from "../../../tournament-service/src/tournament-matches";
import { toView } from "../../../tournament-service/src/tournament-view";
import type { BracketMatch, Tournament } from "@/lib/tournament";
import type { Destination } from "@/lib/tournament-boards";
import type { CreateTournamentRequest } from "@/lib/tournament-requests";
import { settlePlayers } from "@/test/fake-registrations";
import { type FakeTournament, fakeTournament, view } from "@/test/fake-tournaments";

/*
 * The groups of the fake match-engine's tournaments (spec: group-tournaments), with tournament-service's own code for
 * their tables, boards and markers (which needs npm ci in tournament-service, for its link to shared). The contract test
 * checks the real responses.
 */

export type FakeGroupStage = GroupStage;

type Schedule = Record<number, NonNullable<BracketMatch["schedule"]>>;

/** The fake as tournament-service would have stored it. A live match's attempt is its number, as it has only one. */
function stored(tournament: FakeTournament): GroupTournament {
  const { groupStage, scoring, schedule = {}, results, format, lines, players, registrations = [], corrected = [], stats = {} } = tournament;
  const places = Object.entries(schedule);
  return {
    tournamentId: tournament.tournamentId,
    creatorSubject: tournament.creatorSubject,
    creatorName: tournament.creatorName,
    name: tournament.name,
    venueKey: tournament.venueKey,
    venueName: tournament.venueName,
    createdAt: tournament.startsAt,
    startsAt: tournament.startsAt,
    version: tournament.version,
    format,
    lines,
    results,
    playerCount: (players ?? groupStage!.groups.flat()).length + registrations.filter(({ state }) => state === "registered").length,
    ...(players !== undefined && { players }),
    groupStage: { ...groupStage!, totals: groupStage!.totals },
    scoring: {
      startingScore: scoring!.startingScore,
      boardCount: scoring!.boardCount,
      liveViewing: true,
      schedule: Object.fromEntries(
        places.flatMap(([index, place]): [string, Scoring["schedule"][string]][] => {
          if (place.state === "held") return [];
          const { board } = place;
          return [[index, place.state === "live" ? { board, state: "live", attempt: Number(index) } : { board, state: "waiting" }]];
        }),
      ),
      held: places.filter(([, { state }]) => state === "held").map(([index]) => Number(index)),
      corrected,
      scored: [...new Set([...Object.keys(stats), ...Object.keys(groupStage!.totals)].map(Number))],
    },
  } as GroupTournament;
}

/** Takes back what tournament-service decided, keeping the legs of the matches being played. */
function keep(tournament: FakeTournament, { groupStage, scoring }: GroupTournament): void {
  const before = tournament.schedule ?? {};
  const schedule: Schedule = {};
  for (const [index, { board, state }] of Object.entries(scoring.schedule)) {
    schedule[Number(index)] = state === "live" ? before[Number(index)]! : { state, board };
  }
  for (const index of scoring.held) schedule[index] = { state: "held" };
  Object.assign(tournament, { groupStage, schedule });
}

export function refreshGroupStage(tournament: FakeTournament): void {
  keep(tournament, refreshGroups(stored(tournament)));
}

export function moveInGroupStage(tournament: FakeTournament, index: number, to: Destination): void {
  const moved = moveInGroups(stored(tournament), index, to);
  if (moved === undefined) throw new Error(`The UI offered a move that tournament-service refuses: ${index}`);
  keep(tournament, moved);
}

const refused = (what: string) => new Error(`The UI offered what tournament-service refuses: ${what}`);

/** What POST and PUT /tournaments store of the groups asked for, with live viewing and enough boards. */
export function setUndrawnGroups(tournament: FakeTournament, request: NonNullable<CreateTournamentRequest["groupStage"]>): void {
  const players = tournament.players!;
  const { startingScore, ...asked } = request;
  const settings = asked as GroupSettings;
  if (!fits(players.length < MIN_GROUP_PLAYERS ? settings.maxPlayers : players.length, settings)) {
    throw refused(`${players.length} players in ${JSON.stringify(request)}`);
  }
  Object.assign(tournament, { groupStage: undrawnStage(settings), scoring: { startingScore, boardCount: settings.groupCount, liveViewing: true } });
  settlePlayers(tournament);
}

/** POST .../draw: the players in the order given, dealt into groups in turn. */
export function drawGroupStage(tournament: FakeTournament): void {
  const stage = { ...tournament.groupStage!, ...planFor(tournament.players!.length, tournament.groupStage!) };
  const boards = Array.from({ length: stage.groupCount }, (_, i) => i + 1);
  if (!boards.every((board) => tournament.paired?.[board])) throw refused("the draw, with a board not paired");
  const groups = dealGroups(tournament.players!, stage.groupCount, (max) => max - 1);
  const matches = groups.flatMap((group) => ORDER_OF_PLAY[group.length]!).length;
  delete tournament.players;
  delete tournament.registrations;
  tournament.scoring!.boardCount = stage.groupCount;
  Object.assign(tournament, { groupStage: { ...stage, groups }, results: Array(knockoutSize(stage) - 1 + matches).fill(null) });
  refreshGroupStage(tournament);
}

/** PUT .../matches/{index}/marker. */
export function chooseInGroupStage(tournament: FakeTournament, index: number, marker: number | "volunteer"): void {
  const chosen = chooseMarker(stored(tournament), index, marker);
  if (chosen === undefined) throw refused(`${marker} to mark ${index}`);
  keep(tournament, chosen);
}

/** PUT .../groups/{group}/bull. A tie that isn't one is dropped by the refresh. */
export function recordInGroupStage(tournament: FakeTournament, seats: number[]): void {
  const stage = tournament.groupStage!;
  const isSame = (bull: number[]) => bull.toSorted().join() === seats.toSorted().join();
  tournament.groupStage = { ...stage, bulls: [...stage.bulls.filter((bull) => !isSame(bull)), seats] };
  if (hasKnockoutStarted(stored(tournament))) throw refused("nearest the bull, once the knockout has started");
  refreshGroupStage(tournament);
  if (!tournament.groupStage.bulls.some(isSame)) throw refused(`nearest the bull for ${seats}`);
}

/** DELETE .../players/{seat}. */
export function removeFromGroupStage(tournament: FakeTournament, seat: number): void {
  const before = stored(tournament);
  const group = groupsOf(before.groupStage, before.results).find(({ seats }) => seats.some((player) => player.seat === seat));
  const isLive = group?.matches.some(({ match, top, bottom }) => (top === seat || bottom === seat) && before.scoring.schedule[match.index]?.state === "live");
  if (group === undefined || isLive || group.seats.length <= before.groupStage.advancing || hasKnockoutStarted(before)) throw refused(`removing ${seat}`);
  tournament.groupStage = { ...tournament.groupStage!, removed: [...tournament.groupStage!.removed, seat] };
}

export function groupStageView(tournament: FakeTournament): Pick<Tournament, "playerCount" | "status" | "champion" | "players" | "rounds" | "groupStage"> {
  const legs = Object.entries(tournament.schedule ?? {}).flatMap(([index, place]) =>
    place.state === "live" && place.legs !== undefined
      ? [{ board: place.board, paired: true, pairedAt: null, lastSeenAt: null, live: { matchIndex: Number(index), attempt: Number(index), legs: place.legs } }]
      : [],
  );
  const { playerCount, status, champion, players, rounds, groupStage } = toView(stored(tournament), "", legs);
  return { playerCount, status, champion, players, rounds, groupStage } as ReturnType<typeof groupStageView>;
}

/** GET /public/tournaments/{id}…, with the fields tournament-service sends; undefined for its 404. */
export function publicAnswer(tournament: FakeTournament | undefined, segments: readonly string[]): unknown {
  if (tournament?.groupStage === undefined) return undefined;
  const shown = view(tournament, "");
  try {
    requirePublic(tournament.tournamentId, { ...stored(tournament), isPublic: tournament.isPublic === true, status: shown.status });
  } catch {
    return undefined;
  }
  if (segments.length === 0) return PublicTournamentSchema.parse(shown);
  if (segments[0] === "champion") return PublicChampionSchema.optional().parse(tournament.championStats);
  return PublicMatchDetailSchema.optional().parse(tournament.stats?.[Number(segments[1])]);
}

/** Seats are numbered across the groups. */
export function renameSeat(stage: FakeGroupStage, seat: number, name: string): void {
  let first = 0;
  for (const group of stage.groups) {
    if (seat - first < group.length) {
      group[seat - first] = name;
      return;
    }
    first += group.length;
  }
}

export const GROUPS = [["Ann", "Bob", "Cat", "Dan"], ["Eve", "Fay", "Gus", "Hal"]];

/**
 * Bob's tournament of 8 in 2 groups of 4, the top 2 going through, drawn: 3 to 8 are Group 1's matches (Bob v Cat, Ann v
 * Dan, Ann v Bob, Cat v Dan, Ann v Cat, Bob v Dan), 9 to 14 Group 2's, in the same places, and 0 to 2 the knockout's.
 */
export function groupsTournament(change: Partial<FakeTournament> = {}, stage: Partial<FakeGroupStage> = {}): FakeTournament {
  const tournament = fakeTournament({
    players: [],
    lines: [],
    name: "Friday Groups",
    results: Array(15).fill(null),
    scoring: { startingScore: 501, boardCount: 2, liveViewing: true },
    isPublic: true,
    groupStage: { ...undrawnStage({ maxPlayers: 24, groupCount: 2, advancing: 2, bestOf: 3 }), groups: GROUPS.map((group) => [...group]), ...stage },
    ...change,
  });
  // Not drawn yet.
  if (change.players !== undefined) return Object.assign(tournament, { players: change.players, results: [] });
  // So that every match on a board has its marker, those given in `change` too.
  refreshGroupStage(tournament);
  return tournament;
}

const TOP = { top: 2, bottom: 0 };

/** Every group match's result, whoever is named first winning: each group finishes in the order of its names. */
export const groupResults = (knockout: FakeTournament["results"] = [null, null, null]): FakeTournament["results"] => [...knockout, ...Array(12).fill(TOP)];
