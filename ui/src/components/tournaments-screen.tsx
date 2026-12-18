"use client";

import { useSearchParams } from "next/navigation";
import { useApp } from "@/components/app-provider";
import TabScreen, { TaskScreen } from "@/components/tab-screen";
import TournamentList, { VenueTournaments } from "@/components/tournament-list";
import TournamentWizard from "@/components/tournament-wizard";
import { tournamentPath } from "@/lib/tournament";
import type { Phase } from "@/lib/tournament-time";

/** Where a venue's tournaments are: its key, and its name to show while they load. */
export function venuePath(venueKey: string, venueName: string): string {
  return `/tournaments/venue?${new URLSearchParams({ key: venueKey, name: venueName })}`;
}

const isPhase = (value: string | null): value is Phase => value === "live" || value === "upcoming" || value === "results";

/**
 * Tournaments, the third tab (spec: tournaments, D21, D26): every tournament, by venue, and Create. The list's own tab is
 * in the address (/tournaments?tab=results), so Back from a tournament returns to it.
 */
export default function TournamentsScreen() {
  const { open, swap } = useApp();
  const tab = useSearchParams().get("tab");
  return (
    <TabScreen>
      <TournamentList
        tab={isPhase(tab) ? tab : null}
        onTab={(chosen) => swap(`/tournaments?tab=${chosen}`)}
        onOpenTournament={(tournamentId) => open(tournamentPath(tournamentId))}
        onOpenVenue={(venue) => open(venuePath(venue.venueKey, venue.venueName))}
        onCreate={() => open("/tournaments/new")}
      />
    </TabScreen>
  );
}

/** A venue's tournaments (/tournaments/venue?key=…&name=…), under Tournaments. */
export function VenueTournamentsScreen() {
  const { open, back } = useApp();
  const params = useSearchParams();
  const venueKey = params.get("key") ?? "";
  return (
    <TabScreen>
      <VenueTournaments
        // A fresh list for each venue.
        key={venueKey}
        venue={{ venueKey, venueName: params.get("name") ?? venueKey }}
        onOpenTournament={(tournamentId) => open(tournamentPath(tournamentId))}
        onBack={() => back("/tournaments")}
      />
    </TabScreen>
  );
}

/** Making a tournament (/tournaments/new), full screen. Its page takes its place, so Back from it is the list. */
export function NewTournamentScreen() {
  const { swap, back } = useApp();
  return (
    <TaskScreen>
      <TournamentWizard
        onCreated={(tournament) => swap(tournamentPath(tournament.tournamentId))}
        onCancel={() => back("/tournaments")}
      />
    </TaskScreen>
  );
}
