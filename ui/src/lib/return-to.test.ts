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

  it("goes back to a tournament page once, then forgets it", () => {
    saveReturnTo(PATH, storage);

    expect(storage.getItem(RETURN_TO_KEY)).toBe(PATH);
    expect(takeReturnTo(storage)).toBe(PATH);
    expect(takeReturnTo(storage)).toBeNull();
  });

  it("has nowhere to go back to when nothing was saved", () => {
    expect(takeReturnTo(storage)).toBeNull();
  });

  it.each([
    "https://evil.example/tournament?id=00000000-0000-4000-8000-000000000001",
    "//evil.example/tournament?id=00000000-0000-4000-8000-000000000001",
    "/tournament?id=00000000-0000-4000-8000-000000000001&next=https://evil.example",
    "/tournament?id=not-a-uuid",
    "/tournament?id=00000000-0000-4000-8000-0000000000011",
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
