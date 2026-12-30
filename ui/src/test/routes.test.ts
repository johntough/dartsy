import { describe, expect, it } from "vitest";
import { metadata as leagueMetadata } from "@/app/(app)/leagues/[address]/page";
import { metadata as invitationMetadata } from "@/app/(app)/leagues/join/page";
import { metadata as tournamentInvitationMetadata } from "@/app/(app)/tournaments/join/page";
import BoardPage, { metadata } from "@/app/board/page";
import BoardScreen from "@/components/board-screen";
import { ROUTES } from "@/test/app";

// Every page under src/app/(app), keyed by the path Next serves it at. The brackets are escaped: a glob reads them as
// a pattern.
const FILES = import.meta.glob<{ default: unknown }>("/src/app/\\(app\\)/**/page.tsx", { eager: true });
const PAGES = Object.fromEntries(
  Object.entries(FILES).map(([file, page]) => [
    file.replace("/src/app/(app)", "").replace(/\/?page\.tsx$/, "") || "/",
    page.default,
  ]),
);

describe("the test app's routes", () => {
  it("are the app's routes, each showing the screen its page.tsx exports", () => {
    expect(PAGES).toEqual(ROUTES);
  });

  it("leave out board mode's, which is outside the app's layout and not for search engines", () => {
    expect(BoardPage).toBe(BoardScreen);
    expect(metadata.robots).toEqual({ index: false });
  });

  it("keep a league's page, which anyone can open, and invitations out of search engines", () => {
    for (const { robots } of [leagueMetadata, invitationMetadata, tournamentInvitationMetadata]) expect(robots).toEqual({ index: false });
  });
});
