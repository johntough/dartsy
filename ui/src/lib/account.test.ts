import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, resetFakes } from "@/test/fakes";
import { deleteAccount, forgetPlayer } from "@/lib/account";

vi.mock("@/lib/auth", async () => (await import("@/test/fakes")).authModule);

const items = new Map<string, string>();
const storage = {
  get length() {
    return items.size;
  },
  key: (index: number) => [...items.keys()][index] ?? null,
  getItem: (key: string) => items.get(key) ?? null,
  removeItem: (key: string) => void items.delete(key),
} as unknown as Storage;

beforeEach(() => {
  resetFakes();
  items.clear();
  vi.stubGlobal("localStorage", storage);
});

const FORGET = ["POST /tournaments/forgetMe", "POST /leagues/forgetMe"];
const sent = () => api.requests.map(({ method, path }) => `${method} ${path}`);

describe("deleteAccount", () => {
  it("asks again until everything is deleted", async () => {
    api.accountDeletionsLeft = 3;

    await deleteAccount();

    expect(sent()).toEqual([...FORGET, ...Array(3).fill("DELETE /user/me")]);
    expect(api.registered).toBe(false);
  });

  it.each(["tournaments", "leagues"])("keeps the account when the player's name can't be taken off their %s", async (what) => {
    api.fail("POST", new RegExp(`^/${what}/forgetMe$`), 500);

    await expect(deleteAccount()).rejects.toMatchObject({ status: 500 });

    expect(sent()).not.toContain("DELETE /user/me");
    expect(api.registered).toBe(true);
  });

  it("throws when it fails", async () => {
    api.fail("DELETE", /^\/user\/me$/, 500);

    await expect(deleteAccount()).rejects.toMatchObject({ status: 500 });
  });
});

describe("forgetPlayer", () => {
  it("removes what's stored for the player, and nothing else", () => {
    const kept = {
      "dartsy.cricket": JSON.stringify({ ownerSubject: "bob" }),
      "dartsy.returnTo": "/leagues/x",
      "dartsy.empty": "null",
      "dartsy-theme": "dark",
      other: JSON.stringify({ ownerSubject: "alice" }),
    };
    for (const key of ["dartsy.match", "dartsy.bobs27", "dartsy.fixtures.s1"]) {
      items.set(key, JSON.stringify({ ownerSubject: "alice" }));
    }
    for (const [key, value] of Object.entries(kept)) items.set(key, value);

    forgetPlayer("alice");

    expect(Object.fromEntries(items)).toEqual(kept);
  });

  it("carries on when storage can't be used", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(() => forgetPlayer("alice", () => { throw new Error("blocked"); })).not.toThrow();

    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
