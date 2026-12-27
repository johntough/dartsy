"use client";

import { useState } from "react";
import ActionDialog from "@/components/action-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const CONFIRMATION = "delete";

/** Deletes the player's account, once they've typed "delete". `onDelete` says whether it worked: if not, they can try again. */
export default function DeleteAccount({ onDelete }: { onDelete: () => Promise<boolean> }) {
  const [isAsking, setIsAsking] = useState(false);
  const [typed, setTyped] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  const ask = () => {
    setTyped("");
    setIsAsking(true);
  };

  const act = async () => {
    setIsBusy(true);
    const isDeleted = await onDelete();
    setIsBusy(false);
    if (isDeleted) setIsAsking(false);
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="mt-6 h-14 w-full border-red-700 text-lg text-red-700 hover:bg-red-700 hover:text-white dark:border-red-400 dark:text-red-400 dark:hover:bg-red-700 dark:hover:text-white sm:mt-8"
        onClick={ask}
      >
        Delete Account
      </Button>
      {isAsking && (
        <ActionDialog
          title="Delete Your Account?"
          description="Your profile, stats, match history and practice games go for good. This can't be undone. Tournaments and leagues you've created stay for everyone else, without your name, and you won't be able to manage them. If you don't want that, delete them first."
          action={isBusy ? "Deleting…" : "Delete Account"}
          isDangerous
          isBusy={isBusy}
          canAct={typed.trim().toLowerCase() === CONFIRMATION}
          onAct={() => void act()}
          onClose={() => setIsAsking(false)}
        >
          <div className="space-y-2">
            <label htmlFor="delete-account" className="block pb-1 text-base">
              To go ahead, type <strong>{CONFIRMATION}</strong>
            </label>
            <Input
              id="delete-account"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              className="h-12 text-base"
            />
          </div>
        </ActionDialog>
      )}
    </>
  );
}
