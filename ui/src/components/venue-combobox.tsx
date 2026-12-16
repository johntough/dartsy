"use client";

import { useId, useState } from "react";
import { MapPin, Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Venue } from "@/lib/tournament";
import { cn } from "@/lib/utils";
import { VENUE_NAME_MAX_LENGTH, canAddVenue, exactVenue, matchVenues } from "@/lib/venues";

interface VenueComboboxProps {
  /** Every saved venue; null while they load. */
  venues: Venue[] | null;
  value: string;
  onChange: (value: string) => void;
}

type Option = { kind: "venue"; venue: Venue } | { kind: "add"; name: string };

/**
 * The venue, typed with saved venues suggested as it's typed (spec: tournaments, D24). When what's typed isn't a saved
 * venue, the last option adds it: it's saved with the tournament. An ARIA combobox: arrow keys move through the
 * options, Enter picks one, Escape closes the list.
 */
export default function VenueCombobox({ venues, value, onChange }: VenueComboboxProps) {
  const id = useId();
  const listId = `${id}-options`;
  const [isOpen, setIsOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const known = venues ?? [];
  const options: Option[] = [
    ...matchVenues(known, value).map((venue) => ({ kind: "venue" as const, venue })),
    ...(canAddVenue(known, value) ? [{ kind: "add" as const, name: value.trim() }] : []),
  ];
  const showList = isOpen && options.length > 0;
  const saved = exactVenue(known, value);

  const choose = (option: Option) => {
    onChange(option.kind === "venue" ? option.venue.displayName : option.name);
    setIsOpen(false);
    setActive(-1);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setIsOpen(true);
      setActive((index) => Math.min(index + 1, options.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter" && showList && active >= 0) {
      event.preventDefault();
      choose(options[active]!);
    } else if (event.key === "Escape") {
      setIsOpen(false);
    }
  };

  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-lg">
        Venue
      </Label>
      <div className="relative">
        <Input
          id={id}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          value={value}
          placeholder={venues === null ? "Loading venues…" : "Where is it being played?"}
          onChange={(event) => {
            onChange(event.target.value);
            setIsOpen(true);
            setActive(-1);
          }}
          onFocus={() => setIsOpen(true)}
          onBlur={() => setIsOpen(false)}
          onKeyDown={onKeyDown}
          maxLength={VENUE_NAME_MAX_LENGTH}
          autoComplete="off"
          autoCapitalize="words"
          className="h-14 text-xl"
        />
        {showList && (
          <ul
            id={listId}
            role="listbox"
            aria-label="Venues"
            className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-lg"
          >
            {options.map((option, index) => (
              <li
                key={option.kind === "venue" ? option.venue.venueKey : "add"}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                // Before the input's blur closes the list.
                onMouseDown={(event) => {
                  event.preventDefault();
                  choose(option);
                }}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-sm px-3 py-3 text-lg",
                  index === active ? "bg-accent text-accent-foreground" : "hover:bg-muted",
                )}
              >
                {option.kind === "venue" ? (
                  <>
                    <MapPin className="h-5 w-5 shrink-0 text-muted-foreground" />
                    <span className="truncate">{option.venue.displayName}</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-5 w-5 shrink-0 text-primary" />
                    <span className="truncate">Add &ldquo;{option.name}&rdquo;</span>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {value.trim() !== "" && (
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {saved ? `${saved.displayName}: a saved venue` : canAddVenue(known, value) ? "A new venue: it's saved with this tournament" : ""}
        </p>
      )}
    </div>
  );
}
