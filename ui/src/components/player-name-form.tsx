"use client";

import { type ReactNode, useRef, useState } from "react";
import { Plus } from "lucide-react";
import PlayerNamesNote from "@/components/player-names-note";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NAME_INPUT_PROPS } from "@/lib/name-input";
import type { AddedNames } from "@/lib/tournament-names";

interface PlayerNameFormProps {
  /** Adds what was typed or pasted. Returns those it refused, and if they're saved straight away, whether they were. */
  onAdd: (input: string) => { refused: AddedNames["refused"]; isSaved?: Promise<boolean> };
  /** Whether anyone at all will be able to see the names (spec: group-tournaments, D32). */
  isPublic: boolean;
  /** How many there are, under the box. */
  children: ReactNode;
}

/** Where a tournament's players are typed, one at a time, or pasted as a list (spec: tournaments, D4). */
export default function PlayerNameForm({ onAdd, isPublic, children }: PlayerNameFormProps) {
  const [typed, setTyped] = useState("");
  const [refused, setRefused] = useState<AddedNames["refused"]>([]);
  const nameInput = useRef<HTMLInputElement>(null);

  const add = (input: string) => {
    const added = onAdd(input);
    setRefused(added.refused);
    if (added.refused.length === 0) setTyped("");
    // The keyboard stays up for the next name (D4).
    nameInput.current?.focus();
    return added;
  };

  const submit = async () => {
    const { isSaved } = add(typed);
    // Back to try again, unless the next name has been started.
    if (isSaved !== undefined && !(await isSaved)) setTyped((now) => (now === "" ? typed : now));
  };

  return (
    <>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Label htmlFor="playerName" className="sr-only">
          Player name
        </Label>
        <Input
          ref={nameInput}
          id="playerName"
          value={typed}
          placeholder="Player name"
          onChange={(event) => setTyped(event.target.value)}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData("text");
            if (/[\r\n\t]/.test(pasted)) {
              event.preventDefault();
              add(pasted);
            }
          }}
          {...NAME_INPUT_PROPS}
          enterKeyHint="enter"
          className="h-14 text-xl"
        />
        <Button type="submit" className="h-14 shrink-0 px-5 text-lg" disabled={typed.trim() === ""}>
          <Plus className="mr-1 h-5 w-5" />
          Add
        </Button>
      </form>
      {refused.length > 0 && (
        <ul className="space-y-1 text-sm text-red-700 dark:text-red-300" aria-live="polite">
          {refused.map(({ name, problem }) => (
            <li key={name}>{problem}</li>
          ))}
        </ul>
      )}
      {children}
      {isPublic && (
        <p className="text-sm font-medium">Players&apos; names will be public. A first name and initial is enough, such as Ann B.</p>
      )}
      <PlayerNamesNote />
    </>
  );
}
