"use client";

import { useState } from "react";
import { Copy, Link2, Plus, Share2, ShieldCheck } from "lucide-react";
import ActionDialog from "@/components/action-dialog";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { RunChange } from "@/hooks/use-change";
import { linkTo, useShare } from "@/hooks/use-share";
import { useToast } from "@/hooks/use-toast";
import { type Administrator, expiryText, type Invitation, inviteProblem, usableInvitations } from "@/lib/administrators";
import { calendarDate, matchDate } from "@/lib/league-home";

interface AdministratorsProps {
  what: "league" | "tournament";
  /** The league's or tournament's own. */
  name: string;
  /** What administrators can do, to follow "Administrators can" and "You won't be able to". */
  canDo: { can: string; cannot: string };
  administrators: readonly Administrator[];
  /** Null for anyone but the creator. */
  invitations: readonly Invitation[] | null;
  isSaving: boolean;
  run: RunChange;
  /** Where an invitation with this code leads. */
  invitationPath: (code: string) => string;
  /** Makes an invitation, returning its code. */
  onInvite: () => Promise<string>;
  onCancel: (invitationId: string) => Promise<void>;
  /** Removes an administrator, or leaves. */
  onRemove: (administrator: Administrator) => Promise<void>;
}

/**
 * Who runs a league or a tournament (spec: leagues, D41-D44; group-tournaments, D51-D54): its creator invites and removes
 * the others, and any of them can leave.
 */
export default function Administrators({
  what,
  name: running,
  canDo,
  administrators,
  invitations: made,
  isSaving,
  run,
  invitationPath,
  onInvite,
  onCancel,
  onRemove,
}: AdministratorsProps) {
  const { toast } = useToast();
  const [removing, setRemoving] = useState<Administrator | null>(null);
  const [newCode, setNewCode] = useState<string | null>(null);

  const now = new Date();
  const isCreator = made !== null;
  const invitations = usableInvitations(made ?? [], now);
  const problem = inviteProblem(what, administrators.length, invitations.length);

  const invite = () => run("Make an Invitation", async () => setNewCode(await onInvite()));

  const remove = async (administrator: Administrator) => {
    const { name, isYou } = administrator;
    const leave = what === "league" ? "Leave the League" : "Leave the Tournament";
    const outcome = await run(isYou ? leave : "Remove the Administrator", async () => {
      await onRemove(administrator);
      toast({ title: isYou ? `You No Longer Run ${running}` : `${name} Has Been Removed` });
    });
    if (outcome !== "failed") setRemoving(null);
  };

  return (
    <div className="space-y-6 px-2">
      <p className="text-muted-foreground">
        Administrators can {canDo.can}. Only {isCreator ? "you" : `the ${what}'s creator`} can invite them or delete the {what}.
      </p>
      <ul className="divide-y rounded-md border" aria-label="Administrators">
        {administrators.map((administrator) => (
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
              <h2 className="mb-1 text-lg font-semibold">Unused invitations</h2>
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
                            await onCancel(invitation.invitationId);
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

      {newCode !== null && <NewInvitation path={invitationPath(newCode)} name={running} onClose={() => setNewCode(null)} />}
      {removing !== null && (
        <ActionDialog
          title={removing.isYou ? `Stop Running ${running}?` : `Remove ${removing.name}?`}
          description={
            removing.isYou
              ? `You won't be able to ${canDo.cannot} it, unless its creator invites you again.`
              : `They won't be able to ${canDo.cannot} the ${what}. Results they've entered stay.`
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
function NewInvitation({ path, name, onClose }: { path: string; name: string; onClose: () => void }) {
  const share = useShare();
  // Null on the server, but this is only ever shown after a tap.
  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-2xl">Invitation Ready</AlertDialogTitle>
          <AlertDialogDescription>
            Send this link to one person. Whoever opens it first can help to run {name}. It won&apos;t be shown again: if it&apos;s lost,
            cancel it and make another.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <p className="select-all rounded-md border bg-muted p-3 text-sm break-all">{linkTo(path)}</p>
        <Button
          className="h-14 text-lg"
          onClick={() => share({ title: `Help run ${name} on Dartsy`, path, copied: "It works once, for one person." })}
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
