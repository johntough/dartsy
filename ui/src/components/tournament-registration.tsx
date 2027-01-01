"use client";

import { useState } from "react";
import { CircleCheck, Clock, Pencil, UserPlus } from "lucide-react";
import ActionDialog from "@/components/action-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NAME_INPUT_PROPS } from "@/lib/name-input";
import type { OwnRegistration, Registration, Tournament } from "@/lib/tournament";
import { ownNameProblem, registerOffer, withdrawalText } from "@/lib/tournament-players";

interface TournamentRegistrationProps {
  tournament: Tournament;
  registration: Registration;
  /** From the player's profile: empty if they haven't set one. */
  playerName: string;
  isSaving: boolean;
  /** "refused": someone in it has that name. */
  onRegister: (name: string) => Promise<"saved" | "refused" | "failed">;
  onWithdraw: () => Promise<unknown>;
}

/**
 * A player's own place in a tournament before its draw (spec: tournament-registration, D1-D6): registering, joining the
 * reserve list, where they are, and withdrawing. Nothing if they haven't registered and can't.
 */
export default function TournamentRegistration({ tournament, registration, playerName, isSaving, onRegister, onWithdraw }: TournamentRegistrationProps) {
  const [asking, setAsking] = useState<"register" | "withdraw" | null>(null);
  const { maxPlayers, placesTaken, yours } = registration;
  const offer = registerOffer(registration);
  if (yours === null && offer === "closed") return null;
  const close = () => setAsking(null);

  return (
    <section aria-label="Your registration" className="space-y-3 rounded-md border p-4">
      <p className="text-muted-foreground">
        {placesTaken} of {maxPlayers} places taken
      </p>
      {/* Always there, so that a screen reader says what it becomes. */}
      <div role="status">{yours !== null && <OwnPlace yours={yours} />}</div>
      {yours === null && offer === "full" && <p className="text-lg">The reserve list is full too. Check back in case someone withdraws.</p>}
      {yours === null && offer !== "full" && (
        <Button onClick={() => setAsking("register")} disabled={isSaving} className="h-14 w-full text-lg sm:w-auto sm:px-8">
          <UserPlus className="mr-2 h-5 w-5" />
          {offer === "place" ? "Register" : "Join the Reserve List"}
        </Button>
      )}
      {(yours?.state === "registered" || yours?.state === "reserve") && (
        <Button variant="outline" onClick={() => setAsking("withdraw")} disabled={isSaving} className="h-12 text-base">
          Withdraw
        </Button>
      )}

      {asking === "register" && yours === null && (offer === "place" || offer === "reserve") && (
        <RegisterDialog
          isPublic={tournament.isPublic === true}
          names={[...tournament.players, ...registration.registered]}
          playerName={playerName}
          isReserve={offer === "reserve"}
          isSaving={isSaving}
          onRegister={onRegister}
          onClose={close}
        />
      )}
      {asking === "withdraw" && yours !== null && (
        <ActionDialog
          title={`Withdraw from ${tournament.name}?`}
          description={withdrawalText(registration)}
          action="Withdraw"
          isDangerous
          isBusy={isSaving}
          onAct={() => void onWithdraw().then(close)}
          onClose={close}
        />
      )}
    </section>
  );
}

function OwnPlace({ yours }: { yours: OwnRegistration }) {
  const Icon = yours.state === "reserve" ? Clock : CircleCheck;
  return (
    <div className="flex items-start gap-3">
      <Icon className="mt-0.5 h-6 w-6 shrink-0 text-primary" aria-hidden />
      <div className="min-w-0 wrap-anywhere">
        <p className="text-lg font-semibold">
          {yours.state === "registered" && `You're registered as ${yours.name}`}
          {yours.state === "confirmed" && `You're confirmed as ${yours.name}`}
          {yours.state === "reserve" && `You're on the reserve list, ${yours.position} of ${yours.of}`}
        </p>
        <p className="text-muted-foreground">
          {yours.state === "registered" && "When you arrive, tell whoever's running it, so they can confirm you before the draw."}
          {yours.state === "confirmed" && "You'll be in the draw. If you can't play, tell whoever's running it."}
          {yours.state === "reserve" && `As ${yours.name}. You'll get a place if enough players withdraw. We'll email you then, if you have tournament emails on in your profile.`}
        </p>
      </div>
    </div>
  );
}

interface RegisterDialogProps {
  isPublic: boolean;
  /** Everyone in it that the player can see. */
  names: readonly string[];
  playerName: string;
  isReserve: boolean;
  isSaving: boolean;
  onRegister: TournamentRegistrationProps["onRegister"];
  onClose: () => void;
}

/** One question for most: their profile's name, to change if they like, or if it can't be used here (D1, D2). */
function RegisterDialog({ isPublic, names, playerName, isReserve, isSaving, onRegister, onClose }: RegisterDialogProps) {
  const [name, setName] = useState(playerName);
  const [refused, setRefused] = useState<readonly string[]>([]);
  const [isEditing, setIsEditing] = useState(() => ownNameProblem(playerName, names) !== null);
  const problem = ownNameProblem(name, [...names, ...refused]);
  const showsName = isEditing || problem !== null;

  const act = async () => {
    const trimmed = name.trim();
    if ((await onRegister(trimmed)) === "refused") {
      setRefused([...refused, trimmed]);
      setIsEditing(true);
    } else onClose();
  };

  return (
    <ActionDialog
      title={showsName ? (isReserve ? "Join the reserve list" : "Register") : isReserve ? `Join the reserve list as ${name}?` : `Register as ${name}?`}
      description={[
        ...(isReserve ? ["Every place is taken. Reserves get places in the order they joined."] : []),
        `${isReserve ? "Once you have a place, any" : "Any"} signed-in Dartsy player can see your name.`,
        ...(isPublic ? ["After the draw, so can anyone with the link."] : []),
      ].join(" ")}
      action={isReserve ? "Join" : "Register"}
      canAct={problem === null}
      isBusy={isSaving}
      onAct={() => void act()}
      onClose={onClose}
    >
      {showsName ? (
        <div className="space-y-2">
          <Label htmlFor="registerName" className="text-lg">
            Your name
          </Label>
          <Input
            id="registerName"
            value={name}
            onChange={(event) => setName(event.target.value)}
            {...NAME_INPUT_PROPS}
            aria-invalid={problem !== null}
            aria-describedby="registerNameNote"
            className="h-14 text-xl"
          />
          <p
            id="registerNameNote"
            aria-live="polite"
            className={problem === null ? "text-sm text-muted-foreground" : "text-sm text-red-700 wrap-anywhere dark:text-red-300"}
          >
            {problem ?? "For this tournament only. Your profile stays the same."}
          </p>
        </div>
      ) : (
        <Button type="button" variant="outline" className="h-12 text-base" onClick={() => setIsEditing(true)} disabled={isSaving}>
          <Pencil className="mr-2 h-5 w-5" />
          Edit Name
        </Button>
      )}
    </ActionDialog>
  );
}
