import { send } from "@/lib/api-request";

/** Deletes the signed-in player's account. A long history takes several requests. Throws if it couldn't all be deleted. */
export async function deleteAccount(): Promise<void> {
  let status: number;
  do {
    ({ status } = await send("/user/me", { method: "DELETE" }, "delete the account"));
  } while (status === 202);
}

/**
 * Forgets what this device keeps for a player: a match or practice game to resume, and unsaved fixtures. Each is stored
 * with its owner, so other players' stay, as do the device's own settings.
 */
export function forgetPlayer(ownerSubject: string, storage: () => Storage = () => localStorage): void {
  try {
    const stored = storage();
    const keys = Array.from({ length: stored.length }, (_, index) => stored.key(index)!);
    for (const key of keys) {
      if (key.startsWith("dartsy.") && ownerOf(stored.getItem(key)) === ownerSubject) stored.removeItem(key);
    }
  } catch (error) {
    console.error("Couldn't forget the player's games", error);
  }
}

function ownerOf(raw: string | null): unknown {
  try {
    return JSON.parse(raw ?? "").ownerSubject;
  }
  // Stryker disable next-line BlockStatement: an empty catch returns undefined too.
  catch {
    return undefined;
  }
}
