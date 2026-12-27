import { asJson, send } from "@/lib/api-request";

/*
 * The codes that let someone create a tournament, or a season of a league (spec: creation-codes). The server decides
 * whether one can be used; all that's worked out here is a code for the other kind, which can be said more helpfully.
 */

export type CodeKind = "tournament" | "league";

const LETTERS: Record<CodeKind, string> = { tournament: "T", league: "L" };
export const CODE_MAX_LENGTH = 50;

/** "T-XXXX-XXXX-XXXX": what a code of this kind looks like. */
export const codeExample = (kind: CodeKind) => `${LETTERS[kind]}-XXXX-XXXX-XXXX`;

export const CODE_REFUSED = "This code can't be used. Check it, or ask for a new one.";

/** What's wrong with a code that's plainly for the other kind, or null. */
export function wrongKind(code: string, kind: CodeKind): string | null {
  const other = kind === "tournament" ? "league" : "tournament";
  return code.trim().toUpperCase().startsWith(LETTERS[other]) ? `That's a ${other} code. This needs a ${kind} code.` : null;
}

/** Whether a code can be used, without using it: rejects with a 404 if it can't. */
export async function checkCode(kind: CodeKind, code: string): Promise<void> {
  await send(`/${kind}-codes/check`, asJson("POST", { code }), "check the code");
}
