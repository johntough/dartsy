"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { CalendarDays, ChevronRight, Crosshair, Loader2, MapPin, Share2, Trophy, User, UserMinus } from "lucide-react";
import RenamePlayerDialog from "@/components/rename-player-dialog";
import TournamentBracket, { type MatchOpener } from "@/components/tournament-bracket";
import { GroupPage, GroupTables, OnNow, TournamentTabs } from "@/components/tournament-groups";
import { BullDialog, BullPrompts, RemovePlayerDialog } from "@/components/tournament-group-dialogs";
import TournamentManagePanel from "@/components/tournament-manage-panel";
import TournamentMatchSheet from "@/components/tournament-match-sheet";
import TournamentMatchStats from "@/components/tournament-match-stats";
import TournamentRegistration from "@/components/tournament-registration";
import TournamentResultDialog from "@/components/tournament-result-dialog";
import TournamentScreen from "@/components/tournament-screen";
import TournamentSummary from "@/components/tournament-summary";
import TournamentWinner from "@/components/tournament-winner";
import { Button } from "@/components/ui/button";
import { useHeadingFocus } from "@/hooks/use-heading-focus";
import { useShare } from "@/hooks/use-share";
import { type ChangeOutcome, useTournament } from "@/hooks/use-tournament";
import { type BracketMatch, drawnPlayers, lineOf, playersText, scoringText, type Tournament, tournamentPath } from "@/lib/tournament";
import { type Destination, findMatch, matchAction } from "@/lib/tournament-boards";
import {
  allRounds,
  bullTies,
  groupPath,
  isTournamentTab,
  knockoutWait,
  listed,
  openingTab,
  removablePlayers,
  tieKey,
  type TournamentTab,
} from "@/lib/tournament-groups";
import type { TournamentEdit } from "@/lib/tournament-requests";
import { formatStart, type Phase, phaseOf } from "@/lib/tournament-time";

export interface TournamentViewProps {
  tournamentId: string;
  /** Back to the list of tournaments: also where a deleted tournament leaves the creator. None for someone who isn't signed in. */
  onBack?: () => void;
  /** Opens a match to watch it as it's played (spec: tournament-live-viewing, D15). */
  onWatch?: (matchIndex: number) => void;
  /** Opens who runs it (spec: group-tournaments, D52). */
  onAdministrators?: () => void;
  /** Opens who's in it, before the draw (spec: tournament-registration, D16). */
  onPlayers?: () => void;
  /** The signed-in player's, to register with. */
  playerName?: string;
  /** Which tab of one with groups is showing, or which group's page (spec: group-tournaments, D26, D49), from the address. */
  tab?: string | null;
  group?: string | null;
  /** Whether the winner's page is showing, if there's a winner (spec: tournament-board-scoring, D34), from the address. */
  isWinner?: boolean;
  /** The match whose stats are over the page, from the address (D6), and how to open and leave them. */
  statsIndex?: number | null;
  onStats?: (matchIndex: number) => void;
  onBackFromStats?: () => void;
  onTab?: (tab: TournamentTab) => void;
  onGroup?: (group: number) => void;
  /** Back from a group's page. */
  onBackToGroups?: () => void;
  onWinner?: () => void;
  /** Back from the winner's page. */
  onBackToTournament?: () => void;
}

/** For what the page it's on doesn't do. */
const nothing = () => {};

/**
 * A tournament, for anyone signed in, kept up to date (spec: tournaments, D16, D18, D19, D21): a summary until its draw
 * is made, then its bracket (tournament-board-scoring, D29). Whoever runs it has a panel to manage it, and can enter
 * results and rename players; everyone else sees it read-only. If it's scored on boards, they can watch its live matches and open the
 * stats of those that have been played.
 */
export default function TournamentView(props: TournamentViewProps) {
  return <LoadedTournament {...props} loaded={useTournament(props.tournamentId)} />;
}

interface LoadedTournamentProps extends TournamentViewProps {
  loaded: ReturnType<typeof useTournament>;
  /** Not signed in, so shown what's public (spec: group-tournaments, D31): `onWatch` has them log in first. */
  isVisitor?: boolean;
}

export function LoadedTournament({
  tournamentId,
  loaded,
  isVisitor = false,
  onBack,
  onWatch = nothing,
  onAdministrators = nothing,
  onPlayers = nothing,
  playerName = "",
  tab = null,
  group = null,
  isWinner = false,
  statsIndex = null,
  onStats = nothing,
  onBackFromStats = nothing,
  onTab = nothing,
  onGroup = nothing,
  onBackToGroups = nothing,
  onWinner = nothing,
  onBackToTournament = nothing,
}: LoadedTournamentProps) {
  const { state, isSaving, retry, refresh, makeDraw, edit, saveResult, rename, remove, setBoardCount, moveMatch, recordBull, chooseMarker, removePlayer, setVisibility, unpair, register, withdraw } =
    loaded;
  // The stats take the page's place once they've loaded, so nothing else flashes up in between. From a link there's no
  // page to keep: they're shown as loading.
  const [shownStats, setShownStats] = useState(statsIndex);
  if (statsIndex === null && shownStats !== null) setShownStats(null);
  const isShowingStats = statsIndex !== null && shownStats === statsIndex;
  const isOpeningStats = statsIndex !== null && !isShowingStats;
  const groupCount = state.kind === "ready" ? (state.tournament.groupStage?.groups.length ?? 0) : 0;
  // A group there isn't is no group: the tournament's own page.
  const shownGroup = group !== null && /^[1-8]$/.test(group) && Number(group) <= groupCount ? Number(group) : null;
  // Without a winner, as when the final's result is cleared, it's the tournament's own page.
  const winner = isWinner && state.kind === "ready" ? state.tournament.champion : null;
  useHeadingFocus(isShowingStats ? "stats" : winner !== null ? "winner" : shownGroup !== null ? `group ${shownGroup}` : state.kind);

  // The stats start at the top, and going back returns to where the bracket was.
  const bracketScroll = useRef(0);
  const viewStats = (matchIndex: number) => {
    bracketScroll.current = window.scrollY;
    onStats(matchIndex);
  };
  useLayoutEffect(() => {
    if (!isShowingStats) return;
    window.scrollTo(0, 0);
    return () => window.scrollTo(0, bracketScroll.current);
  }, [isShowingStats]);

  // So do a group's page and the winner's.
  const pageScroll = useRef(0);
  const openPage = (open: () => void) => {
    pageScroll.current = window.scrollY;
    open();
  };
  const isShowingPage = shownGroup !== null || winner !== null;
  useLayoutEffect(() => {
    if (!isShowingPage) return;
    window.scrollTo(0, 0);
    return () => window.scrollTo(0, pageScroll.current);
  }, [isShowingPage]);

  if (state.kind !== "ready") {
    return (
      <TournamentScreen title="Tournament" backLabel="Back to Tournaments" onBack={onBack}>
        {state.kind === "loading" && (
          <div className="flex justify-center py-8" role="status" aria-label="Loading the tournament">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        )}
        {state.kind === "notFound" && (
          <p className="py-8 text-center text-lg">This tournament doesn&apos;t exist. It may have been deleted.</p>
        )}
        {state.kind === "error" && (
          <div className="flex flex-col items-center gap-4 py-8 text-center">
            <p className="text-lg">The tournament couldn&apos;t be loaded.</p>
            <Button variant="outline" onClick={retry} className="h-12 px-6 text-base">
              Try again
            </Button>
          </div>
        )}
      </TournamentScreen>
    );
  }

  return (
    <>
      {statsIndex !== null && (
        <TournamentMatchStats
          tournamentId={tournamentId}
          key={statsIndex}
          matchIndex={statsIndex}
          isPublic={isVisitor}
          isOpening={isOpeningStats}
          onShow={() => setShownStats(statsIndex)}
          backLabel={winner !== null ? "Back to Winner" : shownGroup !== null ? `Back to Group ${shownGroup}` : "Back to Tournament"}
          onBack={onBackFromStats}
        />
      )}
      {winner !== null && (
        <div hidden={isShowingStats} inert={isOpeningStats} className={isShowingStats ? undefined : "flex w-full flex-1 flex-col"}>
          <TournamentWinner
            // Loaded again when a result changes.
            key={state.tournament.version}
            tournament={state.tournament}
            name={winner}
            isPublic={isVisitor}
            onViewMatch={viewStats}
            onBack={onBackToTournament}
          />
        </div>
      )}
      {/* Hidden rather than taken away, so the bracket is still scrolled to the same round after the stats or the winner. */}
      <div
        hidden={isShowingStats || winner !== null}
        // Nothing else can be selected while a match's stats open.
        inert={isOpeningStats}
        className={isShowingStats || winner !== null ? undefined : "flex w-full flex-1 flex-col"}
      >
        <Details
          tournament={state.tournament}
          isSaving={isSaving}
          isVisitor={isVisitor}
          onBack={onBack}
          onMakeDraw={makeDraw}
          onEdit={edit}
          onSaveResult={saveResult}
          onRename={rename}
          onDelete={async () => {
            if (await remove()) onBack?.();
          }}
          onSetBoardCount={setBoardCount}
          onMoveMatch={moveMatch}
          onRecordBull={recordBull}
          onChooseMarker={chooseMarker}
          onRemovePlayer={removePlayer}
          onUnpair={unpair}
          onSetVisibility={setVisibility}
          onRefresh={refresh}
          onViewStats={viewStats}
          onWatch={onWatch}
          onAdministrators={onAdministrators}
          onPlayers={onPlayers}
          playerName={playerName}
          onRegister={register}
          onWithdraw={withdraw}
          tab={isTournamentTab(tab) ? tab : null}
          group={shownGroup}
          onTab={onTab}
          onGroup={(chosen) => openPage(() => onGroup(chosen))}
          onBackToGroups={onBackToGroups}
          onWinner={() => openPage(onWinner)}
        />
      </div>
    </>
  );
}

interface DetailsProps {
  tournament: Tournament;
  isSaving: boolean;
  isVisitor: boolean;
  onBack: (() => void) | undefined;
  onMakeDraw: () => Promise<ChangeOutcome>;
  onEdit: (from: Tournament, edit: TournamentEdit) => Promise<ChangeOutcome>;
  onSaveResult: (matchIndex: number, result: BracketMatch["result"]) => Promise<ChangeOutcome>;
  onRename: (line: number, name: string) => Promise<ChangeOutcome>;
  onDelete: () => void;
  onSetBoardCount: (boardCount: number) => void;
  onMoveMatch: (matchIndex: number, to: Destination) => Promise<ChangeOutcome>;
  onRecordBull: (group: number, seats: number[]) => Promise<ChangeOutcome>;
  onChooseMarker: (matchIndex: number, marker: number | "volunteer") => Promise<ChangeOutcome>;
  onRemovePlayer: (seat: number) => Promise<ChangeOutcome>;
  onUnpair: (board: number) => void;
  onSetVisibility: (isPublic: boolean) => void;
  onRefresh: () => void;
  onViewStats: (matchIndex: number) => void;
  onWatch: (matchIndex: number) => void;
  onAdministrators: () => void;
  onPlayers: () => void;
  playerName: string;
  onRegister: ReturnType<typeof useTournament>["register"];
  onWithdraw: ReturnType<typeof useTournament>["withdraw"];
  tab: TournamentTab | null;
  group: number | null;
  onTab: (tab: TournamentTab) => void;
  onGroup: (group: number) => void;
  onBackToGroups: () => void;
  onWinner: () => void;
}

const STATUS: Record<Phase, { label: string; className: string }> = {
  live: { label: "Live", className: "bg-red-600 text-white" },
  upcoming: { label: "Upcoming", className: "bg-muted" },
  results: { label: "Complete", className: "bg-muted" },
};

function Details({
  tournament,
  isSaving,
  isVisitor,
  onBack,
  onMakeDraw,
  onEdit,
  onSaveResult,
  onRename,
  onDelete,
  onSetBoardCount,
  onMoveMatch,
  onRecordBull,
  onChooseMarker,
  onRemovePlayer,
  onUnpair,
  onSetVisibility,
  onRefresh,
  onViewStats,
  onWatch,
  onAdministrators,
  onPlayers,
  playerName,
  onRegister,
  onWithdraw,
  tab,
  group,
  onTab,
  onGroup,
  onBackToGroups,
  onWinner,
}: DetailsProps) {
  const shareLink = useShare();
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  /** The tie nearest the bull is being recorded for. */
  const [bullKey, setBullKey] = useState<string | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);

  const isScored = tournament.scoring !== null;
  // Its creator, or someone they invited (spec: group-tournaments, D51).
  const isAdministrator = tournament.manage !== null;
  // As last loaded, so what's open keeps up with the boards. A match whose player was taken back out of it closes.
  const found = selectedIndex === null ? undefined : findMatch(allRounds(tournament), selectedIndex);
  const selected = found?.match.state === "ready" || found?.match.state === "played" ? found : undefined;
  const closeMatch = () => setSelectedIndex(null);

  const isDrawn = tournament.status !== "upcoming";
  const groupStage = isDrawn ? tournament.groupStage : undefined;
  // As last loaded too: one that's no longer level, or a knockout that has started, closes what's open.
  const ties = isAdministrator && isDrawn ? bullTies(tournament) : [];
  const tie = ties.find((one) => tieKey(one) === bullKey);
  const removable = isAdministrator && groupStage !== undefined && group !== null ? removablePlayers(tournament, group) : [];
  // For good, rather than until there's something to show again.
  if (bullKey !== null && tie === undefined) setBullKey(null);
  if (isRemoving && removable.length === 0) setIsRemoving(false);
  const isComplete = tournament.status === "complete";
  // Where it opened, if the address doesn't say: it doesn't move on by itself while someone's reading it.
  const [openedOn, setOpenedOn] = useState<TournamentTab | null>(null);
  if (openedOn === null && groupStage !== undefined) setOpenedOn(openingTab(tournament));
  // On now goes once it's all over.
  const chosenTab = tab === "now" && isComplete ? null : tab;
  const shownTab = groupStage === undefined ? "knockout" : (chosenTab ?? openedOn ?? openingTab(tournament));
  const canOpen = isScored || isAdministrator;
  const opener: MatchOpener = {
    opens: (match) => matchAction(tournament, match, isVisitor),
    onSelect: (match) => {
      const action = matchAction(tournament, match, isVisitor);
      if (action === "watch") onWatch(match.index);
      else if (action === "stats") onViewStats(match.index);
      else setSelectedIndex(match.index);
    },
  };
  const isShowingMatches = shownTab === "now" || tournament.rounds.length > 0;
  const status = STATUS[phaseOf(tournament, new Date())];

  const share = () =>
    shareLink({
      title: tournament.name,
      path: group === null ? tournamentPath(tournament.tournamentId) : groupPath(tournament.tournamentId, group),
      copied: tournament.isPublic === true && isDrawn ? "Anyone can open it." : "Anyone signed in to Dartsy can open it.",
    });

  const shareButton = (
    <Button variant="outline" onClick={share} className="ml-auto h-11">
      <Share2 className="mr-2 h-5 w-5" />
      Share
    </Button>
  );

  const dialogs = (
    <>
      {selected !== undefined && renaming === null && isScored && (
        <TournamentMatchSheet
          key={selected.match.index}
          tournament={tournament}
          round={selected.round}
          match={selected.match}
          isSaving={isSaving}
          onViewStats={() => {
            closeMatch();
            onViewStats(selected.match.index);
          }}
          onSaveResult={(result) => onSaveResult(selected.match.index, result)}
          onMove={(to) => onMoveMatch(selected.match.index, to)}
          onChooseMarker={(marker) => onChooseMarker(selected.match.index, marker)}
          onRename={setRenaming}
          onWatch={() => onWatch(selected.match.index)}
          isVisitor={isVisitor}
          onClose={closeMatch}
        />
      )}

      {selected !== undefined && renaming === null && !isScored && (
        <TournamentResultDialog
          // A fresh dialog for each match.
          key={selected.match.index}
          round={selected.round}
          match={selected.match}
          isSaving={isSaving}
          onSave={async (result) => {
            if ((await onSaveResult(selected.match.index, result)) !== "failed") closeMatch();
          }}
          onRename={setRenaming}
          onClose={closeMatch}
        />
      )}

      {renaming !== null && (
        <RenamePlayerDialog
          name={renaming}
          others={drawnPlayers(tournament).filter((player) => player !== renaming)}
          isSaving={isSaving}
          onSave={async (name) => {
            const line = lineOf(tournament, renaming);
            if (line !== null && (await onRename(line, name)) !== "failed") {
              setRenaming(null);
              // The match's names have changed: close it rather than show the old ones.
              closeMatch();
            }
          }}
          onClose={() => setRenaming(null)}
        />
      )}

      {tie !== undefined && (
        <BullDialog
          key={bullKey}
          tie={tie}
          isSaving={isSaving}
          onSave={async (seats) => {
            if ((await onRecordBull(tie.group, seats)) !== "failed") setBullKey(null);
          }}
          onClose={() => setBullKey(null)}
        />
      )}

      {isRemoving && (
        <RemovePlayerDialog
          group={groupStage!.groups[group! - 1]!.name}
          players={removable}
          isSaving={isSaving}
          onRemove={async (seat) => {
            if ((await onRemovePlayer(seat)) !== "failed") setIsRemoving(false);
          }}
          onClose={() => setIsRemoving(false)}
        />
      )}
    </>
  );

  if (groupStage !== undefined && group !== null) {
    const groupTies = ties.filter((one) => one.group === group);
    return (
      <TournamentScreen title={groupStage.groups[group - 1]!.name} backLabel="Back to Groups" onBack={onBackToGroups} wide>
        <div className="mb-4 flex flex-wrap items-center gap-3 px-2">
          <p className="min-w-0 text-muted-foreground wrap-break-word">{tournament.name}</p>
          {shareButton}
        </div>
        <GroupPage tournament={{ ...tournament, groupStage }} group={group} opener={opener}>
          {(groupTies.length > 0 || removable.length > 0) && (
            <section aria-labelledby="manageGroup" className="space-y-3 rounded-md border p-3">
              <h2 id="manageGroup" className="font-semibold">
                Manage Group
              </h2>
              <BullPrompts ties={groupTies} isSaving={isSaving} onRecord={(one) => setBullKey(tieKey(one))} />
              <div className="flex flex-wrap gap-2">
                {groupTies
                  .filter(({ isDecided }) => isDecided)
                  .map((one) => (
                    <Button
                      key={tieKey(one)}
                      variant="outline"
                      className="h-auto min-h-12 whitespace-normal py-2 text-base"
                      onClick={() => setBullKey(tieKey(one))}
                      disabled={isSaving}
                    >
                      <Crosshair className="mr-2 h-5 w-5 shrink-0" />
                      <span className="min-w-0 wrap-anywhere">Change Nearest the Bull: {listed(one.players.map(({ name }) => name))}</span>
                    </Button>
                  ))}
                {removable.length > 0 && (
                  <Button
                    variant="outline"
                    className="h-12 text-base text-red-700 dark:text-red-300"
                    onClick={() => setIsRemoving(true)}
                    disabled={isSaving}
                  >
                    <UserMinus className="mr-2 h-5 w-5" />
                    Remove a Player
                  </Button>
                )}
              </div>
            </section>
          )}
        </GroupPage>
        {dialogs}
      </TournamentScreen>
    );
  }

  return (
    <TournamentScreen title={tournament.name} backLabel="Back to Tournaments" onBack={onBack} wide>
      <div className="mb-4 space-y-3 px-2">
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-muted-foreground">
          <li className="flex items-center gap-1.5">
            <MapPin className="h-4 w-4" aria-hidden />
            <span className="sr-only">Venue: </span>
            {tournament.venueName}
          </li>
          <li className="flex items-center gap-1.5">
            <CalendarDays className="h-4 w-4" aria-hidden />
            <span className="sr-only">Starts: </span>
            {formatStart(tournament.startsAt)}
          </li>
          {!isVisitor && (
            <li className="flex items-center gap-1.5">
              <User className="h-4 w-4" aria-hidden />
              Run by {tournament.creatorName}
            </li>
          )}
          <li>{playersText(tournament.playerCount)}</li>
          {isDrawn && tournament.scoring !== null && <li>{scoringText(tournament.scoring)}</li>}
        </ul>
        <div className="flex flex-wrap items-center gap-3">
          <span className={`rounded-full px-3 py-1 text-sm font-semibold ${status.className}`}>{status.label}</span>
          {shareButton}
        </div>
        {tournament.registration !== null && (
          <TournamentRegistration
            tournament={tournament}
            registration={tournament.registration}
            playerName={playerName}
            isSaving={isSaving}
            onRegister={onRegister}
            onWithdraw={onWithdraw}
          />
        )}
        {isAdministrator && (
          <TournamentManagePanel
            tournament={tournament}
            isSaving={isSaving}
            onMakeDraw={onMakeDraw}
            onEdit={onEdit}
            onDelete={onDelete}
            onSetBoardCount={onSetBoardCount}
            onUnpair={onUnpair}
            onRefresh={onRefresh}
            onAdministrators={onAdministrators}
            onPlayers={onPlayers}
            onSetVisibility={onSetVisibility}
          />
        )}
        <BullPrompts ties={ties} isSaving={isSaving} onRecord={(one) => setBullKey(tieKey(one))} />
        {tournament.champion !== null && (
          <button
            type="button"
            onClick={onWinner}
            className="flex w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-md bg-primary p-4 text-primary-foreground hover:bg-primary/90 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <Trophy className="h-8 w-8 shrink-0" aria-hidden />
            <span className="text-xl font-bold">
              <span className="sr-only">Champion: </span>
              {tournament.champion} wins!
            </span>
            <span className="flex items-center text-base underline underline-offset-4">
              View stats
              <ChevronRight className="h-5 w-5" aria-hidden />
            </span>
          </button>
        )}
        {tournament.status === "inProgress" && shownTab === "groups" && (
          <p className="text-sm text-muted-foreground">Select a group to see its matches.</p>
        )}
        {tournament.status === "inProgress" && shownTab !== "groups" && isShowingMatches && canOpen && (
          <p className="text-sm text-muted-foreground">
            {!isScored
              ? "Select a match to enter its result."
              : isAdministrator
                ? "Select a match to enter its result, move it to another board or put it on hold."
                : tournament.scoring?.liveViewing === true
                  ? "Select a live match to watch it, or a finished one to see its stats."
                  : "Select a finished match to see its stats."}
          </p>
        )}
      </div>

      {groupStage !== undefined && <TournamentTabs tab={shownTab} isComplete={isComplete} onChange={onTab} />}
      {groupStage !== undefined && shownTab === "groups" && <GroupTables stage={groupStage} onOpen={onGroup} />}
      {shownTab === "now" && <OnNow tournament={tournament} opener={opener} />}
      {groupStage !== undefined && shownTab === "knockout" && tournament.rounds.length === 0 && (
        <p className="mx-2 rounded-md bg-muted p-4 text-center text-lg">{knockoutWait(groupStage)}</p>
      )}
      {!isDrawn && <TournamentSummary tournament={tournament} />}
      {shownTab === "knockout" && tournament.rounds.length > 0 && (
        <TournamentBracket rounds={tournament.rounds} opener={opener} />
      )}

      {dialogs}
    </TournamentScreen>
  );
}
