"use client";

import { useState } from "react";
import { Copy, Link2, ListOrdered, Plus, Share2, ShieldCheck } from "lucide-react";
import ActionDialog from "@/components/action-dialog";
import { useApp } from "@/components/app-provider";
import CardScreen from "@/components/card-screen";
import { Loading, LoadFailed } from "@/components/load-state";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useLeague, useLeagueChange } from "@/hooks/use-league";
import { useReloadOnReturn } from "@/hooks/use-reloadable";
import { linkTo, useShare } from "@/hooks/use-share";
import { useToast } from "@/hooks/use-toast";
import { type Administrator, invitationPath, type League, leaguePath } from "@/lib/league";
import { calendarDate, expiryText, inviteProblem, matchDate, usableInvitations } from "@/lib/league-home";
import { cancelInvitation, createInvitation, removeAdministrator } from "@/lib/league-requests";

/** Who runs a league (spec: leagues, D41-D44): its creator invites and removes the others, and any of them can leave. */
export default function LeagueAdministrators({ address }: { address: string }) {
  const { back } = useApp();
  const { state, reload, show, retry } = useLeague(address);
  // An invitation may have been used meanwhile.
  useReloadOnReturn(reload);
  return (
    <CardScreen icon={ListOrdered} title="Administrators" backLabel="Back to the League" onBack={() => back(leaguePath(address))}>
      {state.kind === "loading" && <Loading what="the administrators" />}
      {state.kind === "error" && <LoadFailed text="The administrators couldn't be loaded." onRetry={retry} />}
      {(state.kind === "notFound" || (state.kind === "ready" && state.value.manage === null)) && (
        <p className="py-8 text-center text-lg">Only a league&apos;s administrators can see who runs it.</p>
      )}
      {state.kind === "ready" && state.value.manage !== null && (
        <Administrators league={state.value} manage={state.value.manage} onLeague={show} onReload={reload} />
      )}
    </CardScreen>
  );
}

interface AdministratorsProps {
  league: League;
  manage: NonNullable<League["manage"]>;
  onLeague: (league: League) => void;
  onReload: () => Promise<void>;
}

function Administrators({ league, manage, onLeague, onReload }: AdministratorsProps) {
  const { swap } = useApp();
  const { toast } = useToast();
  const { isSaving, run } = useLeagueChange(onReload);
  const [removing, setRemoving] = useState<Administrator | null>(null);
  const [newCode, setNewCode] = useState<string | null>(null);

  const now = new Date();
  const { leagueId } = league;
  const isCreator = manage.invitations !== null;
  const invitations = usableInvitations(manage.invitations ?? [], now);
  const problem = inviteProblem(manage.administrators.length, invitations.length);

  const invite = () =>
    run("Make an Invitation", async () => {
      const { code, league: changed } = await createInvitation(leagueId);
      onLeague(changed);
      setNewCode(code);
    });

  const remove = async ({ adminId, name, isYou }: Administrator) => {
    const outcome = await run(isYou ? "Leave the League" : "Remove the Administrator", async () => {
      const changed = await removeAdministrator(leagueId, adminId);
      toast({ title: isYou ? `You No Longer Run ${league.name}` : `${name} Has Been Removed` });
      if (isYou) swap(changed === null ? "/leagues" : leaguePath(league.address));
      else onLeague(changed!);
    });
    if (outcome !== "failed") setRemoving(null);
  };

  return (
    <div className="space-y-6 px-2">
      <p className="text-muted-foreground">
        Administrators can enter results and run seasons. Only {isCreator ? "you" : "the league's creator"} can invite them or delete the league.
      </p>
      <ul className="divide-y rounded-md border" aria-label="Administrators">
        {manage.administrators.map((administrator) => (
          <li key={administrator.adminId} className="flex min-h-16 items-center gap-3 px-3 py-1">
            <ShieldCheck aria-hidden className="h-6 w-6 shrink-0 text-primary" />
            <span className="min-w-0 flex-1">
              <span className="block text-lg font-semibold leading-tight wrap-break-word">
                {administrator.name}
                {administrator.isYou && " (you)"}
              </span>{" "}
              <span className="block text-sm text-muted-foreground">{administrator.isCreator ? "Creator" : "Administrator"}</span>
            </span>
            {!administrator.isCreator && (isCreator || administrator.isYou) && (
              <Button
                variant="outline"
                className="h-11"
                disabled={isSaving}
                aria-label={administrator.isYou ? undefined : `Remove ${administrator.name}`}
                onClick={() => setRemoving(administrator)}
              >
                {administrator.isYou ? "Leave" : "Remove"}
              </Button>
            )}
          </li>
        ))}
      </ul>

      {isCreator && (
        <>
          {invitations.length > 0 && (
            <section aria-label="Unused invitations">
              <h3 className="mb-1 text-lg font-semibold">Unused invitations</h3>
              <ul className="divide-y rounded-md border">
                {invitations.map((invitation) => {
                  const made = matchDate(calendarDate(new Date(invitation.createdAt)), calendarDate(now));
                  return (
                    <li key={invitation.invitationId} className="flex min-h-16 items-center gap-3 px-3 py-1">
                      <Link2 aria-hidden className="h-6 w-6 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1">
                        <span className="block leading-tight">Made {made}</span>{" "}
                        <span className="block text-sm text-muted-foreground">{expiryText(invitation, now)}</span>
                      </span>
                      <Button
                        variant="outline"
                        className="h-11"
                        disabled={isSaving}
                        aria-label={`Cancel the invitation made ${made}`}
                        onClick={() =>
                          run("Cancel the Invitation", async () => {
                            onLeague(await cancelInvitation(leagueId, invitation.invitationId));
                            toast({ title: "Invitation Cancelled" });
                          })
                        }
                      >
                        Cancel
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <div>
            <Button className="h-14 w-full text-lg" disabled={isSaving || problem !== null} onClick={invite}>
              <Plus aria-hidden />
              Invite an administrator
            </Button>
            <p className="mt-2 text-center text-sm text-muted-foreground">{problem ?? "Makes a link that works once, for one person, within 7 days."}</p>
          </div>
        </>
      )}

      {newCode !== null && <NewInvitation code={newCode} leagueName={league.name} onClose={() => setNewCode(null)} />}
      {removing !== null && (
        <ActionDialog
          title={removing.isYou ? `Stop Running ${league.name}?` : `Remove ${removing.name}?`}
          description={
            removing.isYou
              ? "You won't be able to enter results or manage it, unless its creator invites you again."
              : "They won't be able to enter results or manage the league. Results they've entered stay."
          }
          action={removing.isYou ? "Leave" : "Remove"}
          isDangerous
          isBusy={isSaving}
          onAct={() => remove(removing)}
          onClose={() => setRemoving(null)}
        />
      )}
    </div>
  );
}

/**
 * The link to a new invitation, the one time it's known. Shared from here rather than as soon as it's made: a browser opens
 * its share sheet only for a tap, which a slow answer would outlast, and the link would be lost.
 */
function NewInvitation({ code, leagueName, onClose }: { code: string; leagueName: string; onClose: () => void }) {
  const share = useShare();
  const path = invitationPath(code);
  // Null on the server, but this is only ever shown after a tap.
  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-2xl">Invitation Ready</AlertDialogTitle>
          <AlertDialogDescription>
            Send this link to one person. Whoever opens it first can help to run {leagueName}. It won&apos;t be shown again: if it&apos;s lost,
            cancel it and make another.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <p className="select-all rounded-md border bg-muted p-3 text-sm break-all">{linkTo(path)}</p>
        <Button
          className="h-14 text-lg"
          onClick={() => share({ title: `Help run ${leagueName} on Dartsy`, path, copied: "It works once, for one person." })}
        >
          {canShare ? <Share2 aria-hidden /> : <Copy aria-hidden />}
          {canShare ? "Share link" : "Copy link"}
        </Button>
        <Button variant="outline" className="h-12" onClick={onClose}>
          Done
        </Button>
      </AlertDialogContent>
    </AlertDialog>
  );
}
