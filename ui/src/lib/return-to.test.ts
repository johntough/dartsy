import { beforeEach, describe, expect, it } from "vitest";
import { RETURN_TO_KEY, saveReturnTo, takeReturnTo } from "@/lib/return-to";

/** sessionStorage, in memory. */
class MemoryStorage implements Storage {
  private items = new Map<string, string>();
  get length() {
    return this.items.size;
  }
  clear() {
    this.items.clear();
  }
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  key(index: number) {
    return [...this.items.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
}

const PATH = "/tournament?id=00000000-0000-4000-8000-00000000000A";

describe("return after sign-in", () => {
  let storage: MemoryStorage;
  beforeEach(() => {
    storage = new MemoryStorage();
  });

  it("goes back to the profile, which every email links to, and nothing that only starts or ends like it", () => {
    saveReturnTo("/profile", storage);
    expect(takeReturnTo(storage)).toBe("/profile");
    for (const path of ["/profile/other", "https://elsewhere.test/profile"]) {
      saveReturnTo(path, storage);
      expect(takeReturnTo(storage)).toBeNull();
    }
  });

  it("goes back to a tournament page once, then forgets it", () => {
    saveReturnTo(PATH, storage);

    expect(storage.getItem(RETURN_TO_KEY)).toBe(PATH);
    expect(takeReturnTo(storage)).toBe(PATH);
    expect(takeReturnTo(storage)).toBeNull();
  });

  it.each([
    `${PATH}&tab=groups`,
    `${PATH}&tab=now`,
    `${PATH}&tab=knockout`,
    `${PATH}&group=8`,
    `${PATH}&view=winner`,
    `${PATH}&stats=0`,
    `${PATH}&group=2&stats=1022`,
    `${PATH.replace("?", "/watch?")}&match=0`,
    `${PATH.replace("?", "/watch?")}&match=1022`,
    "/leagues/eastwick",
    "/leagues/ewd",
    "/leagues/EWDL",
    "/leagues/00000000-0000-4000-8000-00000000000A",
    "/leagues/eastwick?season=00000000-0000-4000-8000-000000000001&division=2&tab=results",
    `/leagues/join#${"aZ0-_".repeat(8)}abc`,
    `/tournaments/join#00000000-0000-4000-8000-00000000000A.${"aZ0-_".repeat(8)}abc`,
    "/practice",
  ])("goes back to %j", (path) => {
    saveReturnTo(path, storage);
    expect(takeReturnTo(storage)).toBe(path);
  });

  it("has nowhere to go back to when nothing was saved", () => {
    expect(takeReturnTo(storage)).toBeNull();
  });

  it.each([
    "https://evil.example/tournament?id=00000000-0000-4000-8000-000000000001",
    "//evil.example/tournament?id=00000000-0000-4000-8000-000000000001",
    "/tournament?id=00000000-0000-4000-8000-000000000001&next=https://evil.example",
    `${PATH}&tab=other`,
    `https://evil.example${PATH.replace("?", "/watch?")}&match=0`,
    `${PATH.replace("?", "/watch?")}&match=0&next=evil`,
    `${PATH.replace("?", "/watch?")}&match=10000`,
    PATH.replace("?", "/watch?"),
    `${PATH}&group=9`,
    `${PATH}&view=other`,
    `${PATH}&stats=`,
    `${PATH}&stats=10000`,
    `${PATH}&stats=x`,
    `${PATH}&group=1&tab=now`,
    "/tournament?id=not-a-uuid",
    "/tournament?id=00000000-0000-4000-8000-0000000000011",
    "//evil.example/leagues/eastwick",
    "/leagues/eastwick//evil.example",
    "/leagues/eastwick?next=https://evil.example",
    "/leagues/eastwick?",
    "x/leagues/eastwick",
    "/leagues/ab",
    `/leagues/${"a".repeat(37)}`,
    "/leagues/a_b",
    `/leagues/join#${"a".repeat(42)}`,
    `/leagues/join#${"a".repeat(44)}`,
    `/leagues/join#${"a".repeat(42)}/`,
    `x/leagues/join#${"a".repeat(43)}`,
    `/tournaments/join#00000000-0000-4000-8000-000000000001.${"a".repeat(42)}`,
    `/tournaments/join#00000000-0000-4000-8000-000000000001.${"a".repeat(44)}`,
    `/tournaments/join#00000000-0000-4000-8000-000000000001-${"a".repeat(43)}`,
    `/tournaments/join#${"a".repeat(43)}`,
    `x/tournaments/join#00000000-0000-4000-8000-000000000001.${"a".repeat(43)}`,
    "/practice/cricket",
    "x/practice",
    "x/tournament?id=00000000-0000-4000-8000-000000000001",
    "/",
  ])("never saves or follows %j", (path) => {
    saveReturnTo(path, storage);
    expect(storage.getItem(RETURN_TO_KEY)).toBeNull();

    storage.setItem(RETURN_TO_KEY, path);
    expect(takeReturnTo(storage)).toBeNull();
    expect(storage.getItem(RETURN_TO_KEY)).toBeNull();
  });
});
