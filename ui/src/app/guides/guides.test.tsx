import { existsSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import GuidesPage from "@/app/guides/page";
import RunALeaguePage from "@/app/guides/run-a-league/page";
import RunATournamentPage from "@/app/guides/run-a-tournament/page";
import { GUIDES } from "@/lib/guides";
import { PICTURE_WIDTH, PICTURES } from "@/lib/pictures";

describe("the guides", () => {
  it("are listed, each with a page at its address", () => {
    render(<GuidesPage />);
    for (const { path, title } of Object.values(GUIDES)) {
      expect(screen.getByRole("link", { name: title })).toHaveAttribute("href", path);
      expect(existsSync(`src/app${path}/page.tsx`), path).toBe(true);
    }
  });

  it.each([
    ["Run a tournament", RunATournamentPage],
    ["Run a league", RunALeaguePage],
  ])("%s: numbered steps, in order, and a way to ask", (title, Page) => {
    render(<Page />);
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    const steps = screen.getAllByRole("heading", { level: 2 }).slice(1).map((step) => Number.parseInt(step.textContent!));
    expect(steps).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(screen.getByRole("link", { name: "info@dartsy.co.uk" })).toHaveAttribute("href", "mailto:info@dartsy.co.uk");
  });
});

it.each(Object.values(PICTURES))("there's a picture of $name in each theme, of the size the page keeps free", async ({ name, height }) => {
  for (const theme of ["light", "dark"]) {
    expect(await sharp(`public/images/app/${name}-${theme}.webp`).metadata()).toMatchObject({ width: PICTURE_WIDTH, height });
  }
});
