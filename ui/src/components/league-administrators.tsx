"use client";

import { ListOrdered } from "lucide-react";
import Administrators from "@/components/administrators";
import { useApp } from "@/components/app-provider";
import CardScreen from "@/components/card-screen";
import { Loading, LoadFailed } from "@/components/load-state";
import { useLeague, useLeagueChange } from "@/hooks/use-league";
import { useReloadOnReturn } from "@/hooks/use-reloadable";
import { invitationPath, leaguePath } from "@/lib/league";
import { cancelInvitation, createInvitation, removeAdministrator } from "@/lib/league-requests";

/** Who runs a league (spec: leagues, D41-D44). */
export default function LeagueAdministrators({ address }: { address: string }) {
  const { back, swap } = useApp();
  const { state, reload, show, retry } = useLeague(address);
  const { isSaving, run } = useLeagueChange(reload);
  // An invitation may have been used meanwhile.
  useReloadOnReturn(reload);
  const league = state.kind === "ready" ? state.value : null;
  return (
    <CardScreen icon={ListOrdered} title="Administrators" backLabel="Back to the League" onBack={() => back(leaguePath(address))}>
      {state.kind === "loading" && <Loading what="the administrators" />}
      {state.kind === "error" && <LoadFailed text="The administrators couldn't be loaded." onRetry={retry} />}
      {(state.kind === "notFound" || league?.manage === null) && (
        <p className="py-8 text-center text-lg">Only a league&apos;s administrators can see who runs it.</p>
      )}
      {league !== null && league.manage !== null && (
        <Administrators
          what="league"
          name={league.name}
          canDo={{ can: "enter results and run seasons", cannot: "enter results or manage" }}
          administrators={league.manage.administrators}
          invitations={league.manage.invitations}
          isSaving={isSaving}
          run={run}
          invitationPath={invitationPath}
          onInvite={async () => {
            const { code, league: changed } = await createInvitation(league.leagueId);
            show(changed);
            return code;
          }}
          onCancel={async (invitationId) => show(await cancelInvitation(league.leagueId, invitationId))}
          onRemove={async ({ adminId, isYou }) => {
            const changed = await removeAdministrator(league.leagueId, adminId);
            // Null: one that has never gone live can't be seen by someone who doesn't run it.
            if (isYou) swap(changed === null ? "/leagues" : leaguePath(league.address));
            else show(changed!);
          }}
        />
      )}
    </CardScreen>
  );
}
