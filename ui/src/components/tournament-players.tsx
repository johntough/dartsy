"use client";

import { type ReactNode, useCallback, useRef, useState } from "react";
import { Check, Undo2, X } from "lucide-react";
import ActionDialog from "@/components/action-dialog";
import { useApp } from "@/components/app-provider";
import { Loading, LoadFailed } from "@/components/load-state";
import PlayerNameForm from "@/components/player-name-form";
import TournamentScreen from "@/components/tournament-screen";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useChange } from "@/hooks/use-change";
import { useReloadable, useReloadOnReturn } from "@/hooks/use-reloadable";
import { useToast } from "@/hooks/use-toast";
import { type Registrant, type Registration, type Tournament, tournamentPath } from "@/lib/tournament";
import { listed } from "@/lib/tournament-groups";
import { addNames, byName } from "@/lib/tournament-names";
import { type ListName, notConfirmed, removalText, tooMany } from "@/lib/tournament-players";
import {
  addPlayers,
  confirmRegistrations,
  fetchTournament,
  removeAddedPlayer,
  removeRegistration,
  setRegistration,
  unconfirmRegistration,
} from "@/lib/tournament-requests";

/**
 * Who's in a tournament before its draw, for those who run it (spec: tournament-registration, D16-D21): they confirm who
 * has turned up, add anyone else by hand, and take people off. Each change is saved as it's made.
 */
export default function TournamentPlayers({ tournamentId }: { tournamentId: string }) {
  const { back } = useApp();
  const load = useCallback(() => fetchTournament(tournamentId), [tournamentId]);
  const { state, reload, show, retry } = useReloadable(load);
  // Someone may have registered or withdrawn meanwhile.
  useReloadOnReturn(reload);
  const tournament = state.kind === "ready" ? state.value : null;
  const { registration = null } = tournament ?? {};
  const isDrawn = tournament !== null && tournament.manage !== null && registration === null;
  return (
    <TournamentScreen title="Players" backLabel="Back to the Tournament" onBack={() => back(tournamentPath(tournamentId))}>
      {state.kind === "loading" && <Loading what="the players" />}
      {state.kind === "error" && <LoadFailed text="The players couldn't be loaded." onRetry={retry} />}
      {(state.kind === "notFound" || tournament?.manage === null) && (
        <p className="py-8 text-center text-lg">Only a tournament&apos;s administrators can change its players.</p>
      )}
      {isDrawn && <p className="py-8 text-center text-lg">The draw has been made, so players can&apos;t be changed here.</p>}
      {tournament !== null && registration?.lists && (
        <Lists tournament={tournament} registration={registration} lists={registration.lists} onChanged={show} reload={reload} />
      )}
    </TournamentScreen>
  );
}

interface ListsProps {
  tournament: Tournament;
  registration: Registration;
  lists: NonNullable<Registration["lists"]>;
  onChanged: (tournament: Tournament) => void;
  reload: () => Promise<void>;
}

/** Someone being taken off, and where from. */
interface Removing {
  from: ListName;
  registrationId: string | null;
  name: string;
}

function Lists({ tournament, registration, lists, onChanged, reload }: ListsProps) {
  const { tournamentId } = tournament;
  const { toast } = useToast();
  const { isSaving, run } = useChange("Tournament", reload);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [removing, setRemoving] = useState<Removing | null>(null);

  const { maxPlayers, placesTaken, isOpen } = registration;
  const { confirmed, reserves } = lists;
  const registered = lists.registered.toSorted(byName);
  // Anyone who has gone from the list since they were selected isn't any more.
  const selected = registered.filter(({ registrationId }) => chosen.has(registrationId));
  const over = tooMany(registration, confirmed.length, selected.length);
  const isFull = confirmed.length >= maxPlayers;

  // Names can be added faster than they're saved, so an answer can come after a newer one.
  const newest = useRef(0);
  /** Makes a change, and shows what came of it. Whoever it was about may have gone, so a failure loads the lists again. */
  const change = async (what: string, send: () => Promise<Tournament>, then?: (changed: Tournament) => void): Promise<boolean> => {
    const outcome = await run(what, async () => {
      const changed = await send();
      if (changed.version >= newest.current) onChanged(changed);
      newest.current = Math.max(newest.current, changed.version);
      then?.(changed);
    });
    if (outcome === "failed") await reload();
    return outcome === "saved";
  };

  const confirm = (people: readonly Registrant[]) =>
    change(
      people.length === 1 ? "Confirm the Player" : "Confirm the Players",
      () => confirmRegistrations(tournamentId, people.map(({ registrationId }) => registrationId)),
      ({ registration: changed }) => {
        const gone = changed?.lists ? notConfirmed(people, changed.lists) : [];
        if (gone.length > 0) toast({ title: "Not Everyone Was Confirmed", description: `${listed(gone)} had withdrawn.` });
      },
    );

  const add = (input: string) => {
    const names = confirmed.map(({ name }) => name);
    const others = [...registered, ...reserves].map(({ name }) => name);
    const added = addNames(names, input, maxPlayers, others);
    const fresh = added.names.slice(names.length);
    return { refused: added.refused, ...(fresh.length > 0 && { isSaved: change("Add the Players", () => addPlayers(tournamentId, fresh)) }) };
  };

  const remove = async ({ registrationId, name }: Removing) => {
    await change("Remove the Player", () =>
      registrationId === null ? removeAddedPlayer(tournamentId, name) : removeRegistration(tournamentId, registrationId),
    );
    setRemoving(null);
  };

  const toggle = (registrationId: string) => {
    const next = new Set(chosen);
    if (!next.delete(registrationId)) next.add(registrationId);
    setChosen(next);
  };

  return (
    <div className="space-y-8 px-2">
      <div className="space-y-1">
        <p className="text-muted-foreground wrap-break-word">{tournament.name}</p>
        <p className="text-lg" role="status">
          {placesTaken} of {maxPlayers} places taken
        </p>
      </div>

      <div className="space-y-1 rounded-md border p-3">
        <div className="flex min-h-11 items-center justify-between gap-4">
          <Label htmlFor="isOpen" className="text-lg">
            Players can register
          </Label>
          <Switch
            id="isOpen"
            checked={isOpen}
            disabled={isSaving}
            onCheckedChange={(next) => void change("Change Who Can Register", () => setRegistration(tournamentId, { isOpen: next, maxPlayers }))}
            aria-describedby="isOpenNote"
          />
        </div>
        <p id="isOpenNote" className="text-sm text-muted-foreground">
          {isOpen
            ? "Anyone signed in to Dartsy can put their name down, until the draw is made."
            : "Only those running the tournament can add players. Anyone registered already stays."}
        </p>
      </div>

      {(isOpen || registered.length > 0) && (
        <List title="Registered" count={registered.length} empty="Nobody is waiting to be confirmed.">
          {/* In view however long the list is. */}
          <div className="sticky top-0 z-10 space-y-2 rounded-t-md border-b bg-card p-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex min-h-12 cursor-pointer items-center gap-3 px-1 text-lg">
                <input
                  type="checkbox"
                  checked={selected.length === registered.length}
                  ref={(box) => {
                    if (box !== null) box.indeterminate = selected.length > 0 && selected.length < registered.length;
                  }}
                  onChange={(event) => setChosen(new Set(event.target.checked ? registered.map(({ registrationId }) => registrationId) : []))}
                  className="h-6 w-6 shrink-0 accent-primary"
                />
                Select all
              </label>
              <Button onClick={() => void confirm(selected)} disabled={isSaving || selected.length === 0 || over > 0} className="h-12 px-4 text-base">
                <Check className="mr-2 h-5 w-5" />
                {selected.length === 0 ? "Confirm Registrations" : `Confirm ${selected.length} ${selected.length === 1 ? "Registration" : "Registrations"}`}
              </Button>
            </div>
            {over > 0 && (
              <p role="status" className="px-1 text-sm text-red-700 dark:text-red-300">
                That&apos;s {over} too many for a maximum of {maxPlayers}. Select fewer, or raise the maximum in Edit, on the tournament&apos;s page.
              </p>
            )}
          </div>
          <ul className="divide-y" aria-label="Registered">
            {registered.map(({ registrationId, name }) => (
              <li key={registrationId} className="flex items-center gap-2 pr-1">
                <label className="flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-3 px-3 text-lg">
                  <input
                    type="checkbox"
                    checked={chosen.has(registrationId)}
                    onChange={() => toggle(registrationId)}
                    className="h-6 w-6 shrink-0 accent-primary"
                  />
                  <span className="min-w-0 py-1 leading-tight wrap-anywhere">{name}</span>
                </label>
                <RemoveButton name={name} isSaving={isSaving} onClick={() => setRemoving({ from: "registered", registrationId, name })} />
              </li>
            ))}
          </ul>
        </List>
      )}

      <List
        title="Confirmed"
        count={confirmed.length}
        empty="Nobody yet. The draw is made from the players here."
        before={
          <div className="space-y-3">
            <PlayerNameForm onAdd={add} isPublic={tournament.isPublic === true}>
              <p className="text-sm text-muted-foreground">
                {isFull
                  ? `That's the maximum of ${maxPlayers}. To add more, raise it in Edit, on the tournament's page.`
                  : "Anyone you add is confirmed. Paste a list to add several at once."}
              </p>
            </PlayerNameForm>
          </div>
        }
      >
        <ul className="divide-y" aria-label="Confirmed">
          {confirmed.toSorted(byName).map(({ registrationId, name }) => (
            <li key={name} className="flex min-h-14 items-center gap-1 pl-3 pr-1">
              <span className="min-w-0 flex-1 py-1 text-lg leading-tight wrap-anywhere">{name}</span>
              {registrationId !== null && (
                <Button
                  variant="ghost"
                  className="h-11 shrink-0 px-2"
                  aria-label={`Move back ${name}, to registered`}
                  disabled={isSaving}
                  onClick={() => void change("Move the Player Back", () => unconfirmRegistration(tournamentId, registrationId))}
                >
                  <Undo2 className="mr-1 h-5 w-5" />
                  Move back
                </Button>
              )}
              <RemoveButton name={name} isSaving={isSaving} onClick={() => setRemoving({ from: "confirmed", registrationId, name })} />
            </li>
          ))}
        </ul>
      </List>

      {reserves.length > 0 && (
        <List title="Reserves" count={reserves.length}>
          <p className="border-b p-3 text-sm text-muted-foreground">
            The first reserve gets the next place that comes free. If a registered player hasn&apos;t turned up, you can confirm a reserve who has.
          </p>
          <ol className="divide-y" aria-label="Reserves">
            {reserves.map((reserve, index) => (
              <li key={reserve.registrationId} className="flex min-h-14 items-center gap-1 pl-3 pr-1">
                <span className="w-8 shrink-0 text-muted-foreground tabular-nums">{index + 1}.</span>
                <span className="min-w-0 flex-1 py-1 text-lg leading-tight wrap-anywhere">{reserve.name}</span>
                <Button
                  variant="ghost"
                  className="h-11 shrink-0 px-2"
                  aria-label={`Confirm ${reserve.name}`}
                  disabled={isSaving || isFull}
                  onClick={() => void confirm([reserve])}
                >
                  <Check className="mr-1 h-5 w-5" />
                  Confirm
                </Button>
                <RemoveButton name={reserve.name} isSaving={isSaving} onClick={() => setRemoving({ from: "reserves", ...reserve })} />
              </li>
            ))}
          </ol>
        </List>
      )}

      {removing !== null && (
        <ActionDialog
          title={`Remove ${removing.name}?`}
          description={removalText(registration, removing.from, removing.registrationId !== null)}
          action="Remove"
          isDangerous
          isBusy={isSaving}
          onAct={() => void remove(removing)}
          onClose={() => setRemoving(null)}
        />
      )}
    </div>
  );
}

interface ListProps {
  title: string;
  count: number;
  /** In place of the list, if there's nobody in it. */
  empty?: string;
  /** Above the list. */
  before?: ReactNode;
  children: ReactNode;
}

function List({ title, count, empty, before, children }: ListProps) {
  return (
    <section aria-label={title} className="space-y-3">
      <h2 className="text-xl font-semibold">
        {title} ({count})
      </h2>
      {before}
      {count > 0 ? <div className="rounded-md border">{children}</div> : <p className="text-muted-foreground">{empty}</p>}
    </section>
  );
}

function RemoveButton({ name, isSaving, onClick }: { name: string; isSaving: boolean; onClick: () => void }) {
  return (
    <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0" aria-label={`Remove ${name}`} disabled={isSaving} onClick={onClick}>
      <X className="h-5 w-5" />
    </Button>
  );
}
