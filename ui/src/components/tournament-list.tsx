"use client";

import { useEffect, useState } from "react";
import { ChevronRight, Loader2, MapPin, Plus, Search, Trophy } from "lucide-react";
import TournamentScreen from "@/components/tournament-screen";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCompletedDate } from "@/lib/match-history";
import { groupByVenue, type TournamentPage, type TournamentSummary, type Venue } from "@/lib/tournament";
import { fetchTournaments, fetchVenueTournaments, fetchVenues } from "@/lib/tournament-requests";
import { matchVenues, VENUE_NAME_MAX_LENGTH } from "@/lib/venues";

/** A venue to open: from the list's group headings, or from search. */
export interface VenueChoice {
  venueKey: string;
  venueName: string;
}

interface TournamentListProps {
  onOpenTournament: (tournamentId: string) => void;
  onOpenVenue: (venue: VenueChoice) => void;
  onCreate: () => void;
}

/**
 * The Tournaments tab's first screen (spec: tournaments, D26, D27), with Create beside its title: every player's
 * tournaments, live and finished, newest first and grouped by venue, 30 at a time. The search box finds venues, in the
 * browser, from every venue (loaded once when the screen opens): typing reads nothing from match-engine. Tournament
 * names aren't searched.
 */
export default function TournamentList({ onOpenTournament, onOpenVenue, onCreate }: TournamentListProps) {
  const [query, setQuery] = useState("");
  const [venues, setVenues] = useState<Venue[] | "failed">([]);

  useEffect(() => {
    fetchVenues().then(setVenues, (error) => {
      console.error("Couldn't load the venues", error);
      setVenues("failed");
    });
  }, []);

  const known = venues === "failed" ? [] : venues;
  const isSearching = query.trim() !== "";
  // Every venue that matches, not just the first few the create screen suggests.
  const venueMatches = isSearching ? matchVenues(known, query, known.length) : [];
  const counts = new Map(known.map((venue) => [venue.venueKey, venue.tournamentCount]));

  return (
    <TournamentScreen
      title="Tournaments"
      action={
        <Button onClick={onCreate} className="h-12 shrink-0 px-4 text-base">
          <Plus className="mr-1 h-5 w-5" />
          Create
        </Button>
      }
    >
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          aria-label="Search venues"
          placeholder="Search venues"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          maxLength={VENUE_NAME_MAX_LENGTH}
          className="h-12 pl-10 text-lg"
        />
      </div>

      {isSearching && (
        <section aria-label="Venues found" className="mb-4">
          {venueMatches.length > 0 ? (
            <ul className="divide-y rounded-md border">
              {venueMatches.map((venue) => (
                <li key={venue.venueKey}>
                  <button
                    type="button"
                    onClick={() => onOpenVenue({ venueKey: venue.venueKey, venueName: venue.displayName })}
                    className="flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-muted/50 focus-visible:bg-muted/50"
                  >
                    <MapPin className="h-5 w-5 shrink-0 text-primary" />
                    <span className="flex-1 truncate text-lg">{venue.displayName}</span>
                    <span className="text-muted-foreground">{tournamentCount(venue.tournamentCount)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-8 text-center text-lg text-muted-foreground" aria-live="polite">
              {venues === "failed" ? "The venues couldn't be loaded." : "No venues match."}
            </p>
          )}
        </section>
      )}

      {/* Hidden while searching, not removed: clearing the search shows it again without loading it again. */}
      <div hidden={isSearching}>
        <PagedTournaments
          load={fetchTournaments}
          what="all"
          render={(tournaments) => (
            <div className="space-y-6">
              {groupByVenue(tournaments).map((group) => (
                <section key={group.venueKey} aria-label={group.venueName}>
                  <button
                    type="button"
                    onClick={() => onOpenVenue({ venueKey: group.venueKey, venueName: group.venueName })}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left hover:bg-muted/50 focus-visible:bg-muted/50"
                  >
                    <MapPin className="h-5 w-5 shrink-0 text-primary" />
                    <h3 className="flex-1 truncate text-lg font-semibold">{group.venueName}</h3>
                    {counts.has(group.venueKey) && (
                      <span className="text-sm text-muted-foreground">{tournamentCount(counts.get(group.venueKey)!)}</span>
                    )}
                    <ChevronRight className="h-5 w-5 text-muted-foreground" />
                  </button>
                  <TournamentRows tournaments={group.tournaments} onOpen={onOpenTournament} />
                </section>
              ))}
            </div>
          )}
        />
      </div>
    </TournamentScreen>
  );
}

interface VenueTournamentsProps {
  venue: VenueChoice;
  onOpenTournament: (tournamentId: string) => void;
  onBack: () => void;
}

/** One venue's tournaments, newest first, 30 at a time. */
export function VenueTournaments({ venue, onOpenTournament, onBack }: VenueTournamentsProps) {
  return (
    <TournamentScreen title={venue.venueName} backLabel="Back to Tournaments" onBack={onBack}>
      <PagedTournaments
        load={(cursor) => fetchVenueTournaments(venue.venueKey, cursor)}
        what="venue"
        render={(tournaments) => <TournamentRows tournaments={tournaments} onOpen={onOpenTournament} />}
      />
    </TournamentScreen>
  );
}

const tournamentCount = (count: number) => `${count} ${count === 1 ? "tournament" : "tournaments"}`;

type ListState =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "ready"; tournaments: TournamentSummary[]; nextCursor: string | null };

const EMPTY: Record<"all" | "venue", string> = {
  all: "No tournaments yet. Tournaments anyone creates will appear here.",
  venue: "No tournaments at this venue.",
};

interface PagedTournamentsProps {
  load: (cursor: string | null) => Promise<TournamentPage>;
  what: keyof typeof EMPTY;
  render: (tournaments: TournamentSummary[]) => React.ReactNode;
}

/** A list of tournaments a page at a time: loading, the error with Try again, the empty list, and Load more. */
function PagedTournaments({ load, what, render }: PagedTournamentsProps) {
  const [list, setList] = useState<ListState>({ kind: "loading" });
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    load(null).then(
      (page) => current && setList({ kind: "ready", ...page }),
      (error) => {
        console.error("Couldn't load the tournaments", error);
        if (current) setList({ kind: "error" });
      },
    );
    return () => {
      current = false;
    };
    // Loaded once, and again for Try again: not on every render's `load`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const loadMore = async () => {
    if (list.kind !== "ready" || list.nextCursor === null) return;
    setIsLoadingMore(true);
    setMoreFailed(false);
    try {
      const page = await load(list.nextCursor);
      setList({ kind: "ready", tournaments: [...list.tournaments, ...page.tournaments], nextCursor: page.nextCursor });
    } catch (error) {
      console.error("Couldn't load more tournaments", error);
      setMoreFailed(true);
    } finally {
      setIsLoadingMore(false);
    }
  };

  if (list.kind === "loading") {
    return (
      <div className="flex justify-center py-8" role="status" aria-label="Loading tournaments">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (list.kind === "error") {
    return (
      <div className="flex flex-col items-center gap-4 py-8 text-center">
        <p className="text-lg">The tournaments couldn&apos;t be loaded.</p>
        <Button
          variant="outline"
          onClick={() => {
            setList({ kind: "loading" });
            setAttempt((n) => n + 1);
          }}
          className="h-12 px-6 text-base"
        >
          Try again
        </Button>
      </div>
    );
  }
  return (
    <>
      {list.tournaments.length === 0 ? (
        <p className="py-8 text-center text-lg text-muted-foreground">{EMPTY[what]}</p>
      ) : (
        render(list.tournaments)
      )}
      {list.nextCursor !== null && (
        <div className="mt-4 flex flex-col items-center gap-2">
          {moreFailed && <p className="text-sm text-red-700">More tournaments couldn&apos;t be loaded.</p>}
          <Button variant="outline" onClick={loadMore} disabled={isLoadingMore} className="h-12 px-6 text-base">
            {isLoadingMore && <Loader2 className="mr-2 h-5 w-5 animate-spin" />}
            Load more
          </Button>
        </div>
      )}
    </>
  );
}

/** Each tournament: its name and date, its players, and Live or its champion. Selecting one opens its draw. */
function TournamentRows({ tournaments, onOpen }: { tournaments: TournamentSummary[]; onOpen: (id: string) => void }) {
  return (
    <ul className="divide-y" aria-label="Tournaments">
      {tournaments.map((tournament) => (
        <li key={tournament.tournamentId}>
          <button
            type="button"
            onClick={() => onOpen(tournament.tournamentId)}
            className="grid w-full grid-cols-[1fr_auto] items-center gap-x-4 px-2 py-3 text-left hover:bg-muted/50 focus-visible:bg-muted/50 sm:px-4"
          >
            <span className="truncate text-lg font-semibold">{tournament.name}</span>
            <StatusText tournament={tournament} />
            <span className="text-sm text-muted-foreground">
              {formatCompletedDate(tournament.createdAt)} · {tournament.playerCount} players
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function StatusText({ tournament }: { tournament: TournamentSummary }) {
  if (tournament.status === "inProgress") {
    return (
      <span className="row-span-2 rounded-full bg-red-600 px-3 py-1 text-sm font-semibold text-white">Live</span>
    );
  }
  return (
    <span className="row-span-2 flex max-w-40 items-center gap-1 text-sm">
      <Trophy className="h-4 w-4 shrink-0 text-primary" aria-hidden />
      <span className="sr-only">Won by </span>
      <span className="truncate">{tournament.champion}</span>
    </span>
  );
}
