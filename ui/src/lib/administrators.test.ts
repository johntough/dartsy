import { describe, expect, it } from "vitest";
import { expiryText, inviteProblem, usableInvitations } from "@/lib/administrators";

describe("invitations", () => {
  const NOW = new Date("2026-10-05T12:00:00.000Z");
  const until = (expiresAt: string) => ({ invitationId: expiresAt, createdAt: "2026-10-01T00:00:00.000Z", expiresAt });

  it("can be used until they expire", () => {
    const later = until("2026-10-05T12:00:00.001Z");
    expect(usableInvitations([until("2026-10-05T12:00:00.000Z"), later], NOW)).toEqual([later]);
    expect(expiryText(until("2026-10-12T12:00:00.000Z"), NOW)).toBe("Expires in 7 days");
    expect(expiryText(until("2026-10-06T12:00:01.000Z"), NOW)).toBe("Expires in 2 days");
    expect(expiryText(until("2026-10-06T12:00:00.000Z"), NOW)).toBe("Expires within a day");
  });

  it("stop at 5 unused, or 10 administrators counting them", () => {
    expect(inviteProblem("league", 1, 4)).toBeNull();
    expect(inviteProblem("league", 1, 5)).toMatch(/^You have 5 unused/);
    expect(inviteProblem("tournament", 5, 4)).toBeNull();
    expect(inviteProblem("tournament", 6, 4)).toBe("A tournament can have 10 administrators, counting unused invitations.");
    expect(inviteProblem("league", 6, 4)).toBe("A league can have 10 administrators, counting unused invitations.");
  });
});
