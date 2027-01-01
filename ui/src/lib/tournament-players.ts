import { MAX_GROUP_PLAYERS, MIN_GROUP_PLAYERS } from "@/lib/group-setup";
import { MAX_PLAYERS, MIN_PLAYERS, type OwnRegistration, playersText, type Registration, type Tournament } from "@/lib/tournament";
import { nameProblem } from "@/lib/tournament-names";

/*
 * Who's in a tournament before its draw (spec: tournament-registration): what a player can do about their own place, what its
 * director can do with the registered,
 * confirmed and reserve lists, and what the draw is waiting for. tournament-service decides the same, so that nothing it
 * would refuse is offered.
 */

/** The fewest and most a tournament can have, which its maximum can be too. */
export function playerLimits(hasGroups: boolean): { fewest: number; most: number } {
  return hasGroups ? { fewest: MIN_GROUP_PLAYERS, most: MAX_GROUP_PLAYERS } : { fewest: MIN_PLAYERS, most: MAX_PLAYERS };
}

/** The lowest the maximum can go: nobody loses a place they have (D13). More may be taken than there are, which can stay (D12). */
export function lowestMaximum({ maxPlayers, placesTaken }: Pick<Registration, "maxPlayers" | "placesTaken">, hasGroups: boolean): number {
  return Math.min(maxPlayers, Math.max(playerLimits(hasGroups).fewest, placesTaken));
}

/** A maximum as it was typed, or null if it can't be that. */
export function readMaximum(typed: string, fewest: number, most: number): number | null {
  const trimmed = typed.trim();
  const maximum = /^\d+$/.test(trimmed) ? Number(trimmed) : 0;
  return maximum >= fewest && maximum <= most ? maximum : null;
}

/** How many of those selected are too many to confirm, with these confirmed already: 0 if they all fit (D17). */
export function tooMany({ maxPlayers }: Pick<Registration, "maxPlayers">, confirmed: number, selected: number): number {
  return Math.max(0, confirmed + selected - maxPlayers);
}

/** Who was asked to be confirmed and isn't, having withdrawn meanwhile (D18). */
export function notConfirmed(asked: readonly { registrationId: string; name: string }[], lists: NonNullable<Registration["lists"]>): string[] {
  const confirmed = new Set(lists.confirmed.map(({ registrationId }) => registrationId));
  return asked.filter(({ registrationId }) => !confirmed.has(registrationId)).map(({ name }) => name);
}

type Undrawn = Pick<Tournament, "players" | "groupStage" | "boards">;

/**
 * What has to happen before the draw can be made: enough players confirmed, and with groups, a board paired for each, as
 * each has a match waiting as soon as it's drawn (spec: group-tournaments, D6). None: it can be made.
 */
export function drawWaits({ players, groupStage, boards }: Undrawn): string[] {
  const { fewest } = playerLimits(groupStage !== undefined);
  // A board beyond the groups there'd be now is one that was paired for more (D15).
  const unpaired = groupStage && boards?.filter(({ board, paired }) => board <= groupStage.groupCount && !paired);
  return [
    ...(players.length < fewest ? [`The draw needs at least ${fewest} confirmed players. You have ${players.length}.`] : []),
    ...(unpaired?.length
      ? [`Pair every board before making the draw. Not paired yet: ${unpaired.map(({ board }) => `Board ${board}`).join(", ")}.`]
      : []),
  ];
}

/** What making the draw will do (D15, D22). */
export function drawText({ players, groupStage, registration }: Pick<Tournament, "players" | "groupStage" | "registration">): string {
  const left = registration?.registered.length ?? 0;
  const drawn = `${playersText(players.length)} will be drawn at random`;
  const through = groupStage?.advancing === 1 ? "the winner of each goes through" : `the top ${groupStage?.advancing} in each go through`;
  return [
    groupStage === undefined
      ? `${drawn}. Players can't be added or removed afterwards.`
      : `${drawn} into ${groupStage.groupCount} groups, and ${through}. Make it once everyone has arrived: it can't be undone, and players can't be added afterwards.`,
    ...(left === 1 ? ["1 registered player hasn't been confirmed, and won't be in it."] : []),
    ...(left > 1 ? [`${left} registered players haven't been confirmed, and won't be in it.`] : []),
  ].join(" ");
}

export type ListName = "registered" | "confirmed" | "reserves";

/** What taking someone off will do (D10, D20). `hasRegistered`: rather than being added by hand. */
export function removalText(registration: Registration, from: ListName, hasRegistered: boolean): string {
  const { isOpen, maxPlayers, placesTaken, lists } = registration;
  const first = from === "reserves" ? undefined : lists?.reserves[0];
  return [
    ...(from === "reserves" ? ["They'll come off the reserve list."] : []),
    // Nobody moves up while more places are taken than there are (D12).
    ...(first !== undefined && placesTaken <= maxPlayers ? [`Their place goes to ${first.name}, the first reserve.`] : []),
    !hasRegistered
      ? "You can add them again until the draw is made."
      : isOpen
        ? "They can register again, but go to the end of the list."
        : "They can't register again, as registration is closed. You can add them yourself.",
    // D20.
    ...(hasRegistered ? ["We'll email them, unless they've turned that off."] : []),
  ].join(" ");
}

/**
 * How many to expect, to show a knockout's rounds before its draw: those with a place, or as many as there can be while
 * there are too few for a draw.
 */
export function expectedPlayers({ playerCount, registration }: Pick<Tournament, "playerCount" | "registration">): number {
  return playerCount < MIN_PLAYERS && registration !== null ? registration.maxPlayers : playerCount;
}

/**
 * What a player who hasn't registered can do (D9): take a place, join the reserve list, or nothing, as that's full too or
 * registration is closed.
 */
export function registerOffer({ isOpen, maxPlayers, placesTaken, isReserveListFull }: Registration): "place" | "reserve" | "full" | "closed" {
  if (!isOpen) return "closed";
  if (placesTaken < maxPlayers) return "place";
  return isReserveListFull ? "full" : "reserve";
}

/**
 * Why a player can't register under a name, or null if they can (D2). `taken`: everyone they can see in it, and the names
 * the server wouldn't take, as only it knows the reserves'.
 */
export function ownNameProblem(name: string, taken: readonly string[]): string | null {
  const trimmed = name.trim();
  if (taken.some((other) => other.toLowerCase() === trimmed.toLowerCase())) {
    return `Someone in this tournament is already called ${trimmed}. Try adding an initial.`;
  }
  return nameProblem(name, taken);
}

/** What withdrawing will do (D4). Nobody else is told whether there are any reserves. */
export function withdrawalText({ isOpen, maxPlayers, placesTaken, yours }: Registration): string {
  if (!isOpen) return "You can't register again, as registration is closed.";
  if (yours?.state === "reserve") return "If you come back, you'll go to the end of the reserve list.";
  if (placesTaken < maxPlayers) return "You can register again while there are places.";
  return "Your place may go to a reserve. If you come back, you'll go to the end of the reserve list.";
}

/** Where a player is, for the list of tournaments (D8). */
export const OWN_LABELS: Record<OwnRegistration["state"], string> = { registered: "Registered", confirmed: "Confirmed", reserve: "Reserve" };
