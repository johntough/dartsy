import { badRequest, conflict, notFound, unauthorized } from '@dartsy/shared/http';
import { type MatchState, legsPlayed } from '@dartsy/shared/match-state';
import { hashSecret } from '@dartsy/shared/secrets';
import { z } from 'zod';
import { logger } from './config';
import {
  type BoardCredential,
  PAIRING_MS,
  formatCredential,
  isSecret,
  newBoardToken,
  newPairingCode,
  parseAuthorization,
  parsePairingCode,
} from './board-access';
import { type CurrentLeg, type LivePublisher, NO_LIVE_PUBLISHER, type VisitsRequest, announce, checkVisits, legUnderWay } from './board-live';
import { type BoardMatch, type BoardMatchInfo, applySave, legsOf, matchInfo, startMatch, totalsOf } from './board-match';
import {
  MAX_BOARDS,
  type TournamentRepository,
  loadTournament,
  nextVersion,
  parseIndex,
  requireAdministrator,
  requireScoring,
} from './tournament';
import type { BoardStatus, BracketMatch, StoredTournament } from './tournament-bracket';
import { nextOnBoard } from './group-schedule';
import { type MarkerView, markerView } from './markers';
import { hasGroups, isGroupMatch, matchesOf } from './tournament-matches';
import { boardState, isClosed, scoredOnBoard, startOnBoard } from './tournament-schedule';

/*
 * The devices that score a tournament's boards (spec: tournament-board-scoring, D4, D5, D7, D12). A device isn't signed
 * in. Its token, checked here before anything else, gives it one board of one tournament and nothing more.
 *
 * Boards finish at about the same time, so a device doesn't name the version it's changing. The server reads, applies
 * the change and writes it if nothing else was written meanwhile, or starts again from the read, the token included.
 */

/** POST /boards/pair. */
export const PairRequestSchema = z.object({ pairing: z.string() });

/** POST /board/matches/{matchIndex}/start. */
export const StartMatchRequestSchema = z.object({ firstThrower: z.enum(['top', 'bottom']) });

export type StartMatchRequest = z.infer<typeof StartMatchRequestSchema>;

/** A paired board, as its device's token is checked against. */
export interface PairedBoard {
  tokenHash?: string | undefined;
  lastSeenAt?: string | undefined;
  /** What the board is scoring, and with live viewing the leg under way (spec: tournament-live-viewing, D18). */
  live?: BoardStatus['live'];
}

/** A match stored with its board's live score, if the board is still paired to the device with this token. */
export interface BoardWrite {
  tournamentId: string;
  tokenHash: string;
  now: string;
  match: BoardMatch;
  /** The match is new. Otherwise it must be stored, live, in this attempt and with no more legs than this. */
  isStart: boolean;
  /** Stored with it, on condition that its version is the one before. Absent for the end of a leg. */
  tournament?: StoredTournament;
}

/**
 * The leg a board's match is in the middle of (spec: tournament-live-viewing, D5), stored if the board is still paired
 * to the device with this token, is playing this attempt of this match with these legs won, and has no newer leg.
 */
export interface VisitsWrite {
  tournamentId: string;
  board: number;
  tokenHash: string;
  matchIndex: number;
  attempt: number;
  legs: { top: number; bottom: number };
  currentLeg: CurrentLeg;
}

/** Boards and their matches in dartsy-tournament-scoring. Reads are strongly consistent. */
export interface BoardRepository {
  /** Keeps a new pairing code for a board, in place of any before. The device paired now stays paired. */
  offerPairing(tournamentId: string, board: number, codeHash: string, expiresAt: string): Promise<void>;
  /** Swaps a code that hasn't expired for a token, in place of any before: once only. False if it can't be. */
  redeemPairing(tournamentId: string, board: number, codeHash: string, tokenHash: string, now: string): Promise<boolean>;
  /** Forgets a board's device, and any pairing code. */
  unpair(tournamentId: string, board: number): Promise<void>;
  findBoard(tournamentId: string, board: number): Promise<PairedBoard | undefined>;
  /** Notes that the device with this token was seen, if it's still paired. */
  seen(tournamentId: string, board: number, tokenHash: string, now: string): Promise<void>;
  findMatch(tournamentId: string, matchIndex: number): Promise<BoardMatch | undefined>;
  /** All of it or none. False if something else was written first, or a condition of BoardWrite isn't met. */
  saveMatch(write: BoardWrite): Promise<boolean>;
  /** One write, with no transaction. False if a condition of VisitsWrite isn't met. */
  saveVisits(write: VisitsWrite): Promise<boolean>;
}

/**
 * GET /board. `liveViewing`: each visit is to be sent as well, for viewers (spec: tournament-live-viewing, D4, D12).
 * With it, a live match's `currentLeg` is the leg under way as the board last sent it, for a device to carry on from
 * (D18): absent before the leg's first visit, and without live viewing. `marker` and `upNext`: only for a tournament with
 * groups (spec: group-tournaments, D46).
 */
export type BoardView = { tournamentName: string; board: number; liveViewing: boolean } & BoardCalls & (
  | { state: 'next'; match: BoardMatchInfo }
  | { state: 'live'; match: BoardMatchInfo; matchState: MatchState; currentLeg?: CurrentLeg }
  | { state: 'waiting' | 'allComplete' | 'closed' | 'notDrawn' }
);

/** Who marks the board's match, and the match after it, so that nobody has to be looked for. Null: nobody, or none, yet. */
interface BoardCalls {
  marker?: MarkerView | null;
  upNext?: { top: string; bottom: string; marker: MarkerView | null } | null;
}

/** A device polls every 10 seconds, so it's noted as seen at most once a minute. */
export const SEEN_EVERY_MS = 60 * 1000;

/**
 * The longest wait before each try at a change that others are also making. 8 boards at most, and one of those writing
 * at once always gets through.
 */
export const RETRY_PAUSES_MS = [0, 50, 100, 200, 200, 400, 400, 400];

export class BoardService {
  constructor(
    private readonly tournaments: Pick<TournamentRepository, 'find'>,
    private readonly boards: BoardRepository,
    /** Waits for up to this long, at random, so that boards that collided don't collide again. */
    private readonly pause: (mostMs: number) => Promise<void>,
    private readonly clock: () => Date = () => new Date(),
    /** Tells a live-viewing tournament's viewers how its matches go (spec: tournament-live-viewing, D10). */
    private readonly publisher: LivePublisher = NO_LIVE_PUBLISHER,
  ) {}

  /** A code for the organiser to show as a QR code. The tournament's administrators only, and only for a board in use. */
  async offerPairing(tournamentId: string, boardNumber: string, subject: string): Promise<{ pairing: string; expiresAt: string }> {
    const tournament = await loadTournament(this.tournaments, tournamentId, true);
    requireAdministrator(tournament, subject);
    const scoring = requireScoring(tournament);
    const board = parseBoard(boardNumber);
    if (tournament.status === 'complete') throw badRequest(`Tournament ${tournamentId} is complete`);
    // Not while it finishes its last match, when its device may need replacing.
    if (isClosed(scoring, board)) throw badRequest(`Board ${board} is closed`);
    const code = newPairingCode(tournamentId, board);
    const expiresAt = new Date(this.clock().getTime() + PAIRING_MS).toISOString();
    await this.boards.offerPairing(tournamentId, board, hashSecret(code.secret), expiresAt);
    return { pairing: formatCredential(code), expiresAt };
  }

  /** Cuts a board's device off at once. The tournament's administrators only. */
  async unpair(tournamentId: string, boardNumber: string, subject: string): Promise<void> {
    const tournament = await loadTournament(this.tournaments, tournamentId);
    requireAdministrator(tournament, subject);
    requireScoring(tournament);
    const board = parseBoard(boardNumber);
    await this.boards.unpair(tournamentId, board);
    logger.info(`Board ${board} of tournament ${tournamentId} unpaired`, { event: 'board_unpaired', tournamentId, board });
  }

  /** Swaps a pairing code for the board's token. 401 if it's wrong, used or expired, without saying which. */
  async pair(pairing: string): Promise<{ token: string }> {
    const code = parsePairingCode(pairing);
    if (code === undefined) throw unauthorized('Malformed pairing code');
    const { tournamentId, board } = code;
    const token = newBoardToken(tournamentId, board);
    const now = this.clock().toISOString();
    if (!(await this.boards.redeemPairing(tournamentId, board, hashSecret(code.secret), hashSecret(token.secret), now))) {
      throw unauthorized(`Pairing code for board ${board} of tournament ${tournamentId} is wrong, used or expired`);
    }
    logger.info(`Board ${board} of tournament ${tournamentId} paired`, { event: 'board_paired', tournamentId, board });
    return { token: formatCredential(token) };
  }

  /** What the device's board has to show now. */
  async view(authorization: string | undefined): Promise<BoardView> {
    const device = this.credential(authorization);
    return this.merged(async () => {
      const { tournament, paired, tokenHash } = await this.authorise(device);
      const now = this.clock();
      if (paired.lastSeenAt === undefined || now.getTime() - Date.parse(paired.lastSeenAt) >= SEEN_EVERY_MS) {
        await this.boards.seen(device.tournamentId, device.board, tokenHash, now.toISOString());
      }
      const matches = matchesOf(tournament);
      const shown = boardState(matches, requireScoring(tournament), device.board);
      const about = aboutBoard(tournament, device.board);
      if (shown.state === 'next') {
        return { ...about, ...callsFor(tournament, device.board, shown.matchIndex), state: shown.state, match: matchInfo(tournament, shown.matchIndex) };
      }
      if (shown.state === 'live') return this.liveView(tournament, device.board, shown, paired.live);
      return { ...about, state: shown.state };
    });
  }

  /** Starts the match waiting on the device's board. Sent again, it gives the match that was started. */
  async start(authorization: string | undefined, matchIndex: string, { firstThrower }: StartMatchRequest): Promise<BoardView> {
    const device = this.credential(authorization);
    const { tournamentId, board } = device;
    return this.merged(async () => {
      const { tournament, paired, tokenHash } = await this.authorise(device);
      const scoring = requireScoring(tournament);
      const index = parseIndex(matchIndex, tournament.results.length, 'match');
      const entry = scoring.schedule[index];
      if (entry?.board !== board) throw conflict(`Match ${index} of tournament ${tournamentId} isn't on board ${board}`);
      if (entry.state === 'live') return this.liveView(tournament, board, { matchIndex: index, attempt: entry.attempt }, paired.live);

      // Only ever goes up, so no two starts in a tournament share one.
      const attempt = tournament.version + 1;
      const now = this.clock().toISOString();
      const info = matchInfo(tournament, index);
      const match = startMatch({ tournamentId, info, board, attempt, firstThrower, startedAt: now });
      const started = nextVersion({ ...tournament, scoring: startOnBoard(scoring, index, attempt) });
      if (!(await this.boards.saveMatch({ tournamentId, tokenHash, now, match, isStart: true, tournament: started }))) {
        return undefined;
      }
      logger.info(`Match ${index} of tournament ${tournamentId} started`, { event: 'board_match_started', tournamentId, board });
      await announce(this.publisher, tournament, index, { type: 'started', attempt, legsPlayed: 0, seq: 0, matchState: match.match });
      return { ...aboutBoard(tournament, board), ...callsFor(tournament, board, index), state: 'live', match: info, matchState: match.match };
    });
  }

  /**
   * Saves the device's copy of its match at the end of a leg. The last one puts the result in the bracket, and the next
   * match on the board. A 409 means the match isn't this device's to score any more. Sent again, it changes nothing.
   */
  async save(authorization: string | undefined, matchIndex: string, update: MatchState): Promise<void> {
    const device = this.credential(authorization);
    const { tournamentId, board } = device;
    const index = parseIndex(matchIndex, Infinity, 'match');
    const completed = await this.merged(async () => {
      const { tournament, tokenHash } = await this.authorise(device);
      const stored = await this.boards.findMatch(tournamentId, index);
      if (stored?.board !== board || stored.match.matchId !== update.matchId) {
        throw conflict(`Match ${index} of tournament ${tournamentId} isn't being scored by this device`);
      }
      // This save arriving again, after its first response was lost.
      if (stored.status === 'complete') return false;

      const now = this.clock().toISOString();
      const match = applySave(stored, update, now);
      const write = { tournamentId, tokenHash, now, match, isStart: false };
      const event = { attempt: match.attempt, legsPlayed: legsPlayed(match.match), seq: 0, matchState: match.match } as const;
      if (match.status === 'live') {
        if (!(await this.boards.saveMatch(write))) return undefined;
        await announce(this.publisher, tournament, index, { type: 'leg', ...event });
        return false;
      }

      const scoring = requireScoring(tournament);
      const entry = scoring.schedule[index];
      // Read a moment apart: the match was abandoned or finished in between.
      if (entry?.state !== 'live' || entry.attempt !== match.attempt) return undefined;
      const changed = nextVersion({
        ...tournament,
        ...(hasGroups(tournament) && isGroupMatch(tournament, index) && {
          groupStage: { ...tournament.groupStage, totals: { ...tournament.groupStage.totals, [index]: totalsOf(match) } },
        }),
        results: tournament.results.with(index, legsOf(match)),
        scoring: scoredOnBoard(scoring, index),
      });
      if (!(await this.boards.saveMatch({ ...write, tournament: changed }))) return undefined;
      await announce(this.publisher, tournament, index, { type: 'complete', ...event });
      return true;
    });
    if (completed) {
      logger.info(`Match ${index} of tournament ${tournamentId} completed`, { event: 'board_match_completed', tournamentId, board });
    }
  }

  /**
   * Keeps the leg a live-viewing tournament's board is in the middle of, and tells its viewers (spec:
   * tournament-live-viewing, D5). Sent after every visit, and dropped by the device if it fails, so it's tried once: a
   * 409 if the board has moved on (another leg, an abandon, or a newer send got in first).
   */
  async saveVisits(authorization: string | undefined, matchIndex: string, request: VisitsRequest): Promise<void> {
    const device = this.credential(authorization);
    const { tournamentId, board } = device;
    const { tournament, tokenHash } = await this.authorise(device);
    const scoring = requireScoring(tournament);
    if (scoring.liveViewing !== true) throw notFound(`Tournament ${tournamentId} has no live viewing`);
    const index = parseIndex(matchIndex, tournament.results.length, 'match');
    checkVisits(request, scoring.startingScore);
    const { attempt, legs, seq, starter, visits } = request;
    const write = { tournamentId, board, tokenHash, matchIndex: index, attempt, legs, currentLeg: { starter, visits, seq } };
    if (!(await this.boards.saveVisits(write))) {
      throw conflict(`Match ${index} of tournament ${tournamentId} isn't at that point on board ${board}`);
    }
    const legsPlayed = legs.top + legs.bottom;
    await announce(this.publisher, tournament, index, { type: 'visit', attempt, legsPlayed, seq, currentLeg: { starter, visits } });
  }

  /**
   * Undefined if the match isn't the one the tournament has live: they're read a moment apart. `live` is the board's
   * item as read with the token.
   */
  private async liveView(
    tournament: StoredTournament,
    board: number,
    { matchIndex, attempt }: { matchIndex: number; attempt: number },
    live: PairedBoard['live'],
  ): Promise<BoardView | undefined> {
    const stored = await this.boards.findMatch(tournament.tournamentId, matchIndex);
    if (stored?.attempt !== attempt) return undefined;
    const about = aboutBoard(tournament, board);
    const calls = callsFor(tournament, board, matchIndex);
    const view = { ...about, ...calls, state: 'live', match: matchInfo(tournament, matchIndex), matchState: stored.match } as const;
    const currentLeg = about.liveViewing ? legUnderWay(live, matchIndex, attempt, legsOf(stored)) : undefined;
    return currentLeg === undefined ? view : { ...view, currentLeg };
  }

  /** The header's credential. Anything malformed is refused without a read, so junk costs next to nothing. */
  private credential(authorization: string | undefined): BoardCredential {
    const device = parseAuthorization(authorization);
    if (device === undefined) throw unauthorized('No board token');
    return device;
  }

  /** The device's board and tournament, if its token is the one the board was last paired with. */
  private async authorise(device: BoardCredential) {
    const { tournamentId, board, secret } = device;
    const paired = await this.boards.findBoard(tournamentId, board);
    if (paired === undefined || !isSecret(secret, paired.tokenHash)) {
      throw unauthorized(`Not the device paired with board ${board} of tournament ${tournamentId}`);
    }
    const tournament = await this.tournaments.find(tournamentId, true);
    if (tournament === undefined) throw unauthorized(`Tournament ${tournamentId} is gone`);
    return { paired, tournament, tokenHash: hashSecret(secret) };
  }

  /** Tries a change until it's made: it gives undefined if something else changed first. */
  private async merged<T>(change: () => Promise<T | undefined>): Promise<T> {
    for (const most of RETRY_PAUSES_MS) {
      await this.pause(most);
      const made = await change();
      if (made !== undefined) return made;
    }
    // A 500, so the device sends it again. Not a 409: that would tell it to stop scoring.
    throw new Error(`Other changes got in first ${RETRY_PAUSES_MS.length} times`);
  }
}

function parseBoard(value: string): number {
  const board = parseIndex(value, MAX_BOARDS + 1, 'board');
  if (board === 0) throw badRequest('Boards are numbered from 1');
  return board;
}

function callsFor(tournament: StoredTournament, board: number, index: number): BoardCalls {
  if (!hasGroups(tournament)) return {};
  const matches = matchesOf(tournament);
  const next = nextOnBoard(tournament, board);
  const card = (match: BracketMatch) => ({ top: match.top!, bottom: match.bottom!, marker: markerView(tournament, match) });
  return { marker: markerView(tournament, matches[index]!), upNext: next === undefined ? null : card(matches[next]!) };
}

/** What every board screen says: whose board it is, and whether its visits are watched. Boards are only ever scored. */
function aboutBoard(tournament: StoredTournament, board: number): Pick<BoardView, 'tournamentName' | 'board' | 'liveViewing'> {
  return { tournamentName: tournament.name, board, liveViewing: tournament.scoring!.liveViewing === true };
}
