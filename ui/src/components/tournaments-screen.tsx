"use client";

import { useSearchParams } from "next/navigation";
import { useApp } from "@/components/app-provider";
import InvitationScreen, { type InvitationKind } from "@/components/invitation-screen";
import TabScreen, { TaskScreen } from "@/components/tab-screen";
import TournamentAdministrators from "@/components/tournament-administrators";
import TournamentList, { VenueTournaments } from "@/components/tournament-list";
import TournamentPlayers from "@/components/tournament-players";
import TournamentWizard from "@/components/tournament-wizard";
import { tournamentPath } from "@/lib/tournament";
import { acceptInvitation, checkInvitation } from "@/lib/tournament-requests";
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

/** Who runs a tournament (/tournament/administrators?id=…), under Tournaments. */
export function TournamentAdministratorsScreen() {
  const tournamentId = useSearchParams().get("id") ?? "";
  return (
    <TabScreen>
      <TournamentAdministrators key={tournamentId} tournamentId={tournamentId} />
    </TabScreen>
  );
}

/** Who's in a tournament before its draw (/tournament/players?id=…), under Tournaments. */
export function TournamentPlayersScreen() {
  const tournamentId = useSearchParams().get("id") ?? "";
  return (
    <TabScreen>
      <TournamentPlayers key={tournamentId} tournamentId={tournamentId} />
    </TabScreen>
  );
}

const TOURNAMENT_INVITATION: InvitationKind = {
  what: "tournament",
  joinPath: "/tournaments/join",
  title: "Help run a tournament",
  welcome: "You've been invited to be a darts tournament's administrator. Log in or sign up to see which, and to accept.",
  offer: "make the draw, enter results and run the boards",
  listPath: "/tournaments",
  check: async (code) => {
    const { tournamentId, name, isAdministrator } = await checkInvitation(code);
    return { name, path: tournamentPath(tournamentId), isAdministrator };
  },
  accept: async (code) => {
    const { tournamentId, name } = await acceptInvitation(code);
    return { name, path: tournamentPath(tournamentId) };
  },
};

/** An invitation to help run a tournament (/tournaments/join#<code>). */
export function JoinTournamentScreen() {
  return <InvitationScreen kind={TOURNAMENT_INVITATION} />;
}
