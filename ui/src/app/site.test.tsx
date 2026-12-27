import { existsSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import manifest from "@/app/manifest";
import NotFound from "@/app/not-found";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";

it("opens from a home screen as an app, with icons that exist", () => {
  const { name, start_url, display, icons } = manifest();
  expect({ name, start_url, display }).toEqual({ name: "Dartsy", start_url: "/", display: "standalone" });
  expect(icons!.map(({ sizes, purpose }) => [sizes, purpose])).toEqual([["192x192", undefined], ["512x512", undefined], ["512x512", "maskable"]]);
  for (const { src } of icons!) expect(existsSync(`public${src}`), src).toBe(true);
});

it("lets search engines read every page, and lists the home page and guides", () => {
  expect(robots()).toEqual({ rules: { userAgent: "*", allow: "/" }, sitemap: "https://www.dartsy.co.uk/sitemap.xml" });
  expect(sitemap().map(({ url }) => url)).toEqual([
    "https://www.dartsy.co.uk/",
    "https://www.dartsy.co.uk/guides",
    "https://www.dartsy.co.uk/guides/score-a-match",
    "https://www.dartsy.co.uk/guides/practice-games",
    "https://www.dartsy.co.uk/guides/add-to-your-phone",
    "https://www.dartsy.co.uk/guides/run-a-tournament",
    "https://www.dartsy.co.uk/guides/run-a-league",
  ]);
});

it("leads back from an address with nothing at it", () => {
  render(<NotFound />);
  expect(screen.getByRole("heading", { name: "Page not found" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Go to Dartsy" })).toHaveAttribute("href", "/");
});
