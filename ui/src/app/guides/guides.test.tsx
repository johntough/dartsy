import { existsSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import AddToYourPhonePage from "@/app/guides/add-to-your-phone/page";
import GuidesPage from "@/app/guides/page";
import PracticeGamesPage from "@/app/guides/practice-games/page";
import RunALeaguePage from "@/app/guides/run-a-league/page";
import RunATournamentPage from "@/app/guides/run-a-tournament/page";
import ScoreAMatchPage from "@/app/guides/score-a-match/page";
import { gradeOf } from "@/lib/bobs-27";
import { BOT_LEVELS } from "@/lib/bot";
import { CRICKET_BOT_LEVELS } from "@/lib/bot/cricket-levels";
import { GUIDES, PRACTICE_RULES } from "@/lib/guides";
import { PICTURE_WIDTH, PICTURES } from "@/lib/pictures";

describe("the guides", () => {
  it("each say where they are, for search results", () => {
    const { container } = render(<RunALeaguePage />);
    const data = JSON.parse(container.querySelector('script[type="application/ld+json"]')!.textContent!);
    expect(data["@type"]).toBe("BreadcrumbList");
    expect(data.itemListElement.map(({ position, name, item }: Record<string, unknown>) => [position, name, item])).toEqual([
      [1, "Dartsy", "https://www.dartsy.co.uk/"],
      [2, "Guides", "https://www.dartsy.co.uk/guides"],
      [3, "Run a league", "https://www.dartsy.co.uk/guides/run-a-league"],
    ]);
  });

  it("are listed, each with a page at its address", () => {
    render(<GuidesPage />);
    for (const { path, title } of Object.values(GUIDES)) {
      expect(screen.getByRole("link", { name: title })).toHaveAttribute("href", path);
      expect(existsSync(`src/app${path}/page.tsx`), path).toBe(true);
    }
  });

  it.each([
    ["Run a tournament", RunATournamentPage, 10],
    ["Run a league", RunALeaguePage, 8],
    ["Score a match", ScoreAMatchPage, 7],
  ])("%s: numbered steps, in order, and a way to ask", (title, Page, count) => {
    render(<Page />);
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    const steps = screen.getAllByRole("heading", { level: 2 }).slice(1).map((step) => Number.parseInt(step.textContent!));
    expect(steps).toEqual(Array.from({ length: count }, (_, index) => index + 1));
    expect(screen.getByRole("link", { name: "info@dartsy.co.uk" })).toHaveAttribute("href", "mailto:info@dartsy.co.uk");
  });

  it("are grouped by who they're for", () => {
    render(<GuidesPage />);
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(["For players", "For organisers"]);
    expect(screen.getAllByRole("listitem")).toHaveLength(Object.keys(GUIDES).length);
  });

  it("have each practice game's rules where its menu links to", () => {
    render(<PracticeGamesPage />);
    for (const [game, id] of Object.entries(PRACTICE_RULES)) {
      expect(screen.getByRole("link", { name: game })).toHaveAttribute("href", `#${id}`);
      expect(document.getElementById(id)?.querySelector("h2")?.textContent).toBe(game);
    }
  });

  it("say how to add Dartsy to each kind of phone", () => {
    render(<AddToYourPhonePage />);
    expect(screen.getByRole("heading", { name: "On an iPhone or iPad" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "On an Android phone or tablet" })).toBeInTheDocument();
  });
});

// The guide's figures, against the rules the games are played by.
it("gives Bob's 27's grades and the bots' levels as the games have them", () => {
  expect([99, 100, 200, 600].map(gradeOf)).toEqual(["Improving", "Consistent", "Strong", "Elite"]);
  expect([BOT_LEVELS[0], BOT_LEVELS.at(-1)]).toMatchObject([{ level: 1, targetAverage: 25 }, { level: 10, targetAverage: 120 }]);
  expect(CRICKET_BOT_LEVELS).toHaveLength(6);
});

it.each(Object.values(PICTURES))("there's a picture of $name in each theme, of the size the page keeps free", async ({ name, height }) => {
  for (const theme of ["light", "dark"]) {
    expect(await sharp(`public/images/app/${name}-${theme}.webp`).metadata()).toMatchObject({ width: PICTURE_WIDTH, height });
  }
});
