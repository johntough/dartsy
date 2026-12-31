"use client";

import { type ReactNode, useId } from "react";
import { ChevronRight } from "lucide-react";
import GroupTable, { GroupTableKey } from "@/components/group-table";
import { MatchCard, type MatchOpener } from "@/components/tournament-bracket";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CARD_HEIGHT } from "@/lib/bracket-layout";
import type { Tournament } from "@/lib/tournament";
import { boardsNow, groupMatches, groupRounds, heldMatches, markerText, type PlacedMatch, type TournamentTab, waitingForBoard } from "@/lib/tournament-groups";

type GroupStage = NonNullable<Tournament["groupStage"]>;

const TABS: { tab: TournamentTab; label: string }[] = [
  { tab: "groups", label: "Groups" },
  { tab: "now", label: "On now" },
  { tab: "knockout", label: "Knockout" },
];

interface TournamentTabsProps {
  tab: TournamentTab;
  /** No On now once it's all over (spec: group-tournaments, D28). */
  isComplete: boolean;
  onChange: (tab: TournamentTab) => void;
}

/** What's showing of a tournament with groups (D26). */
export function TournamentTabs({ tab, isComplete, onChange }: TournamentTabsProps) {
  const shown = TABS.filter((option) => !isComplete || option.tab !== "now");
  return (
    <Tabs value={tab} onValueChange={(value) => onChange(value as TournamentTab)} className="mb-4 px-2">
      <TabsList aria-label="Show" className="grid h-14 w-full gap-1" style={{ gridTemplateColumns: `repeat(${shown.length}, 1fr)` }}>
        {shown.map(({ tab: value, label }) => (
          // No panels: the tabs only choose, so aria-controls would point at nothing.
          <TabsTrigger key={value} value={value} className="h-full px-1 text-base" aria-controls={undefined}>
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

/** Every group's table, each under a way to its own page (D27, D47). */
export function GroupTables({ stage, onOpen }: { stage: GroupStage; onOpen: (group: number) => void }) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-x-8 gap-y-6 lg:grid-cols-2">
        {stage.groups.map((group, i) => (
          <section key={group.name} aria-labelledby={`group${i + 1}`}>
            <h2 className="mb-1 text-xl font-bold">
              <button
                type="button"
                id={`group${i + 1}`}
                onClick={() => onOpen(i + 1)}
                className="flex min-h-12 w-full items-center justify-between rounded-md bg-muted px-3 hover:bg-muted/70 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                {group.name}
                <ChevronRight className="h-6 w-6 text-muted-foreground" aria-hidden />
              </button>
            </h2>
            <GroupTable group={group} labelledBy={`group${i + 1}`} />
          </section>
        ))}
      </div>
      <GroupTableKey advancing={stage.advancing} />
    </div>
  );
}

interface GroupPageProps {
  tournament: Tournament & { groupStage: GroupStage };
  /** From 1. */
  group: number;
  opener: MatchOpener;
  /** What those who run it can do, under its table. */
  children: ReactNode;
}

/** Everything about one group (D47): its table, then what's still to play, then what's been played, the latest first. */
export function GroupPage({ tournament, group: number, opener, children }: GroupPageProps) {
  const { groupStage } = tournament;
  const group = groupStage.groups[number - 1]!;
  const round = groupRounds(tournament)[number - 1]!;
  const { fixtures, results } = groupMatches(group);
  const section = (title: string, matches: typeof fixtures, showsMarker: boolean) =>
    matches.length > 0 && (
      <section aria-labelledby={title}>
        <h2 id={title} className="mb-2 px-2 text-xl font-bold">
          {title}
        </h2>
        <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {matches.map((match) => (
            <li key={match.index}>
              <PlacedCard placed={{ round, match }} opener={opener} showsMarker={showsMarker} />
            </li>
          ))}
        </ol>
      </section>
    );
  return (
    <div className="space-y-6">
      <section aria-labelledby="groupTable">
        <h2 id="groupTable" className="sr-only">
          Table
        </h2>
        <GroupTable group={group} labelledBy="groupTable" />
      </section>
      <GroupTableKey advancing={groupStage.advancing} />
      {children}
      {section("Fixtures", fixtures, true)}
      {section("Results", results, false)}
    </div>
  );
}

/** What's on each board, and next (D28); the knockout's matches that are waiting for one; and every match on hold. */
export function OnNow({ tournament, opener }: { tournament: Tournament; opener: MatchOpener }) {
  return (
    <div className="space-y-6">
      <ul aria-label="Boards" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {boardsNow(tournament).map(({ board, live, next, idle }) => (
          <li key={board} className="space-y-3 rounded-md border p-3" aria-label={`Board ${board}`}>
            <h2 className="text-xl font-bold">Board {board}</h2>
            {live !== null && (
              <Slot title="Now">
                <PlacedCard placed={live} opener={opener} showsRound showsMarker />
              </Slot>
            )}
            {next !== null && (
              <Slot title="Next">
                <PlacedCard placed={next} opener={opener} showsRound showsMarker />
              </Slot>
            )}
            {idle !== null && <p className="text-muted-foreground">{idle}</p>}
          </li>
        ))}
      </ul>
      <PlacedList title="Waiting for a board" matches={waitingForBoard(tournament)} opener={opener} />
      <PlacedList
        title="On hold"
        hint={tournament.manage !== null ? "Select a match to put it back in the queue." : undefined}
        matches={heldMatches(tournament)}
        opener={opener}
      />
    </div>
  );
}

interface PlacedListProps {
  title: string;
  hint?: string;
  matches: readonly PlacedMatch[];
  opener: MatchOpener;
}

/** Matches that aren't on a board, under a heading. Nothing if there are none. */
function PlacedList({ title, hint, matches, opener }: PlacedListProps) {
  const id = useId();
  if (matches.length === 0) return null;
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-2 px-2 text-xl font-bold">
        {title}
      </h2>
      {hint !== undefined && <p className="mb-2 px-2 text-sm text-muted-foreground">{hint}</p>}
      <ul aria-labelledby={id} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {matches.map((placed) => (
          <li key={placed.match.index}>
            <PlacedCard placed={placed} opener={opener} showsRound showsMarker />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Slot({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold text-muted-foreground">{title}</h3>
      {children}
    </div>
  );
}

interface PlacedCardProps {
  placed: PlacedMatch;
  opener: MatchOpener;
  showsRound?: boolean;
  showsMarker: boolean;
}

/** A match as the bracket has it, with who marks it below. */
function PlacedCard({ placed: { round, match }, opener, showsRound = false, showsMarker }: PlacedCardProps) {
  const marker = showsMarker ? markerText(match.marker) : null;
  return (
    <>
      {showsRound && <p className="mb-1 text-sm text-muted-foreground">{round.name}</p>}
      <div style={{ height: CARD_HEIGHT }}>
        <MatchCard round={round} match={match} opens={opener.opens(match)} onSelect={() => opener.onSelect(match)} />
      </div>
      {marker !== null && <p className="mt-1 px-1 text-sm wrap-break-word">{marker}</p>}
    </>
  );
}
