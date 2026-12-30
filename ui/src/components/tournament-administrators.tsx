"use client";

import { useCallback } from "react";
import Administrators from "@/components/administrators";
import { useApp } from "@/components/app-provider";
import { Loading, LoadFailed } from "@/components/load-state";
import TournamentScreen from "@/components/tournament-screen";
import { useChange } from "@/hooks/use-change";
import { useReloadable, useReloadOnReturn } from "@/hooks/use-reloadable";
import { invitationPath, tournamentPath } from "@/lib/tournament";
import { cancelInvitation, createInvitation, fetchTournament, removeAdministrator } from "@/lib/tournament-requests";

/** Who runs a tournament (spec: group-tournaments, D51-D54). */
export default function TournamentAdministrators({ tournamentId }: { tournamentId: string }) {
  const { back, swap } = useApp();
  const load = useCallback(() => fetchTournament(tournamentId), [tournamentId]);
  const { state, reload, show, retry } = useReloadable(load);
  const { isSaving, run } = useChange("Tournament", reload);
  // An invitation may have been used meanwhile.
  useReloadOnReturn(reload);
  const tournament = state.kind === "ready" ? state.value : null;
  return (
    <TournamentScreen title="Administrators" backLabel="Back to the Tournament" onBack={() => back(tournamentPath(tournamentId))}>
      {state.kind === "loading" && <Loading what="the administrators" />}
      {state.kind === "error" && <LoadFailed text="The administrators couldn't be loaded." onRetry={retry} />}
      {(state.kind === "notFound" || tournament?.manage === null) && (
        <p className="py-8 text-center text-lg">Only a tournament&apos;s administrators can see who runs it.</p>
      )}
      {tournament !== null && tournament.manage !== null && (
        <Administrators
          what="tournament"
          name={tournament.name}
          canDo={{ can: "make the draw, enter results and run the boards", cannot: "enter results or manage" }}
          administrators={tournament.manage.administrators}
          invitations={tournament.manage.invitations}
          isSaving={isSaving}
          run={run}
          invitationPath={invitationPath}
          onInvite={async () => {
            const { code, tournament: changed } = await createInvitation(tournamentId);
            show(changed);
            return code;
          }}
          onCancel={async (invitationId) => show(await cancelInvitation(tournamentId, invitationId))}
          onRemove={async ({ adminId, isYou }) => {
            const changed = await removeAdministrator(tournamentId, adminId);
            if (isYou) swap(tournamentPath(tournamentId));
            else show(changed);
          }}
        />
      )}
    </TournamentScreen>
  );
}
