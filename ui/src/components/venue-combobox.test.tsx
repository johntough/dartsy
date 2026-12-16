import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import VenueCombobox from "@/components/venue-combobox";
import type { Venue } from "@/lib/tournament";
import { normaliseKey } from "@/lib/venues";

const venue = (displayName: string): Venue => ({
  venueKey: normaliseKey(displayName),
  displayName,
  tournamentCount: 1,
  lastTournamentAt: "2026-12-01T19:00:00.000Z",
});

const VENUES = ["The Crown", "Crown Inn", "The Plough"].map(venue);

function Harness({ venues = VENUES as Venue[] | null }) {
  const [value, setValue] = useState("");
  return (
    <>
      <VenueCombobox venues={venues} value={value} onChange={setValue} />
      <button type="button">Elsewhere</button>
    </>
  );
}

const box = () => screen.getByRole("combobox", { name: "Venue" });
const options = () => screen.queryAllByRole("option").map((option) => option.textContent);

describe("VenueCombobox", () => {
  it("says the venues are loading until they are", () => {
    render(<Harness venues={null} />);

    expect(box()).toHaveAttribute("placeholder", "Loading venues…");
  });

  it("suggests saved venues as it's typed, and adding a new one", async () => {
    render(<Harness />);

    await userEvent.type(box(), "crown");

    expect(box()).toHaveAttribute("aria-expanded", "true");
    expect(options()).toEqual(["Crown Inn", "The Crown", "Add “crown”"]);
    expect(screen.getByText("A new venue: it's saved with this tournament")).toBeInTheDocument();
  });

  it("doesn't offer to add a saved venue, and says it's saved", async () => {
    render(<Harness />);

    await userEvent.type(box(), "the crown");

    expect(options()).toEqual(["The Crown"]);
    expect(screen.getByText("The Crown: a saved venue")).toBeInTheDocument();
  });

  it("picks an option with the mouse", async () => {
    render(<Harness />);
    await userEvent.type(box(), "plough");

    await userEvent.click(screen.getByRole("option", { name: "The Plough" }));

    expect(box()).toHaveValue("The Plough");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("adds a new venue, trimmed", async () => {
    render(<Harness />);
    await userEvent.type(box(), " The Bell ");

    await userEvent.click(screen.getByRole("option", { name: "Add “The Bell”" }));

    expect(box()).toHaveValue("The Bell");
  });

  it("moves through the options with the arrow keys and picks one with Enter", async () => {
    render(<Harness />);
    await userEvent.type(box(), "crown");

    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}");
    expect(screen.getByRole("option", { name: "Add “crown”" })).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{ArrowUp}{ArrowUp}{ArrowUp}");
    expect(box()).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: "Crown Inn" }).id);

    await userEvent.keyboard("{Enter}");

    expect(box()).toHaveValue("Crown Inn");
    expect(box()).toHaveAttribute("aria-expanded", "false");
    expect(box()).not.toHaveAttribute("aria-activedescendant");
  });

  it("opens the list with the down arrow, and Enter with nothing chosen does nothing", async () => {
    render(<Harness />);
    await userEvent.type(box(), "plough{Escape}");
    expect(box()).toHaveAttribute("aria-expanded", "false");

    await userEvent.keyboard("{Enter}");
    expect(box()).toHaveValue("plough");

    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(box()).toHaveValue("The Plough");
  });

  it("closes the list when it loses focus, and opens it again on focus", async () => {
    render(<Harness />);
    await userEvent.type(box(), "crown");

    await userEvent.click(screen.getByRole("button", { name: "Elsewhere" }));
    expect(screen.queryByRole("listbox")).toBeNull();

    await userEvent.click(box());
    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });

  it("shows no list for a name that matches nothing and can't be added", async () => {
    render(<Harness />);

    await userEvent.type(box(), "?!");

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(box()).toHaveAttribute("aria-expanded", "false");
  });
});
