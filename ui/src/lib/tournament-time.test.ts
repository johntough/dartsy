import { describe, expect, it } from "vitest";
import { dateLimits, dateProblem, formatStart, phaseOf, toInputs, toStartsAt } from "@/lib/tournament-time";

// The browser's time zone is Europe/London (vitest.config.ts): UTC in winter, an hour ahead in summer.
describe("a start, in the browser's time zone", () => {
  it.each([
    ["winter time", "2026-12-18", "19:30", "2026-12-18T19:30:00.000Z", "Fri, 18 Dec, 2026, 19:30"],
    ["summer time", "2027-07-02", "09:05", "2027-07-02T08:05:00.000Z", "Fri, 2 Jul, 2027, 09:05"],
    ["the evening before the clocks go forward", "2027-03-27", "19:00", "2027-03-27T19:00:00.000Z", "Sat, 27 Mar, 2027, 19:00"],
    ["the evening after", "2027-03-28", "19:00", "2027-03-28T18:00:00.000Z", "Sun, 28 Mar, 2027, 19:00"],
    ["midnight", "2027-01-01", "00:00", "2027-01-01T00:00:00.000Z", "Fri, 1 Jan, 2027, 00:00"],
  ])("goes to UTC and back: %s", (_, date, time, startsAt, shown) => {
    expect(toStartsAt({ date, time })).toBe(startsAt);
    expect(toInputs(startsAt)).toEqual({ date, time });
    expect(formatStart(startsAt)).toBe(shown);
  });

  it("can be on another day in UTC", () => {
    expect(toStartsAt({ date: "2027-07-02", time: "00:30" })).toBe("2027-07-01T23:30:00.000Z");
    expect(toInputs("2027-07-01T23:30:00.000Z")).toEqual({ date: "2027-07-02", time: "00:30" });
  });

  it("is null until there's a real date and time", () => {
    expect(toStartsAt({ date: "", time: "" })).toBeNull();
    expect(toStartsAt({ date: "2026-12-18", time: "" })).toBeNull();
    expect(toStartsAt({ date: "", time: "19:30" })).toBeNull();
    expect(toStartsAt({ date: "2026-13-01", time: "19:30" })).toBeNull();
  });
});

describe("the dates offered", () => {
  const now = new Date("2026-12-18T23:30:00.000Z");

  it("are today to this day next year", () => {
    expect(dateLimits(now)).toEqual({ min: "2026-12-18", max: "2027-12-18" });
    // A leap day's next year ends on 1 March.
    expect(dateLimits(new Date("2028-02-29T12:00:00.000Z"))).toEqual({ min: "2028-02-29", max: "2029-03-01" });
  });

  it("are the browser's: already tomorrow in summer time", () => {
    expect(dateLimits(new Date("2027-06-30T23:30:00.000Z")).min).toBe("2027-07-01");
  });

  it.each([
    ["", null],
    ["2026-12-17", "Choose today or a later date"],
    ["2026-12-18", null],
    ["2027-12-18", null],
    ["2027-12-19", "Choose a date within the next year"],
    ["20260-12-18", "Choose a date within the next year"],
  ])("%j: %s", (date, problem) => {
    expect(dateProblem(date, now)).toBe(problem);
  });
});

describe("phaseOf", () => {
  const startsAt = "2026-12-18T19:30:00.000Z";
  const before = new Date("2026-12-18T19:29:59.999Z");
  const at = new Date(startsAt);
  const after = new Date("2026-12-18T19:30:00.001Z");

  it("is live from the start of a drawn tournament, and upcoming until then", () => {
    expect([before, at, after].map((now) => phaseOf({ status: "inProgress", startsAt }, now))).toEqual(["upcoming", "live", "live"]);
  });

  it("is upcoming until it's drawn, however late, and results once it's finished, however early", () => {
    expect([before, at, after].map((now) => phaseOf({ status: "upcoming", startsAt }, now))).toEqual(["upcoming", "upcoming", "upcoming"]);
    expect([before, after].map((now) => phaseOf({ status: "complete", startsAt }, now))).toEqual(["results", "results"]);
  });
});
