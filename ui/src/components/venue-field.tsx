"use client";

import { useCallback, useState } from "react";
import { MapPin } from "lucide-react";
import Choice from "@/components/choice";
import { Picker } from "@/components/fixture-fields";
import { Input } from "@/components/ui/input";
import { useLoaded } from "@/hooks/use-loaded";
import type { Season } from "@/lib/league";
import { fetchPlayedDivision } from "@/lib/league-requests";
import { fetchVenues } from "@/lib/tournament-requests";
import { mergeVenues, savedSpelling, VENUE_NAME_MAX_LENGTH } from "@/lib/venues";

const HOME = "Home team's";
const NEUTRAL = "Neutral venue";
/** Never a venue's name, which has no spaces around it. */
const ADD_NEW = " new";

interface NeutralVenueFieldProps {
  /** Empty until it's chosen or typed. */
  value: string;
  onChange: (value: string) => void;
  leagueId: string;
  season: Pick<Season, "seasonId" | "divisionCount">;
  /** Neutral venues of matches that haven't been saved yet, to choose from too. */
  unsaved?: readonly string[];
}

interface VenueFieldProps extends Omit<NeutralVenueFieldProps, "value" | "onChange"> {
  /** A neutral venue's name, empty until it's chosen; null for the home team's; undefined until either is chosen. */
  value: string | null | undefined;
  onChange: (value: string | null) => void;
}

/** Where a match is played (spec: leagues, D51). */
export default function VenueField({ value, onChange, ...neutral }: VenueFieldProps) {
  const chosen = value === undefined ? "" : value === null ? HOME : NEUTRAL;
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Where is it played?</p>
      <Choice label="Where is it played?" options={[HOME, NEUTRAL]} value={chosen} onChange={(next) => onChange(next === HOME ? null : "")} className="grid-cols-2" />
      {typeof value === "string" && <NeutralVenueField {...neutral} value={value} onChange={onChange} />}
    </div>
  );
}

/** What there is to choose from is only a help, so a new one can still be added without it. */
function orNone(names: Promise<string[]>): Promise<string[]> {
  return names.catch((error) => {
    console.error("Couldn't load the venues", error);
    return [];
  });
}

/** One of the venues tournaments have been at, or that this season's matches are, or a new one. */
function NeutralVenueField({ value, onChange, leagueId, season: { seasonId, divisionCount }, unsaved = [] }: NeutralVenueFieldProps) {
  const [before] = useState(value);
  /** Null while choosing from the list. */
  const [typed, setTyped] = useState<string | null>(null);
  const load = useCallback(async () => {
    const divisions = Array.from({ length: divisionCount }, (_, index) =>
      orNone(
        fetchPlayedDivision(leagueId, seasonId, index + 1).then(({ fixtures, playOffs }) =>
          [...fixtures, ...playOffs].flatMap(({ venue }) => venue ?? []),
        ),
      ),
    );
    const saved = orNone(fetchVenues().then((venues) => venues.map(({ displayName }) => displayName)));
    return (await Promise.all([saved, ...divisions])).flat();
  }, [leagueId, seasonId, divisionCount]);
  const { state } = useLoaded(load);

  const isLoading = state.kind === "loading";
  const names = mergeVenues([...(state.kind === "ready" ? state.value : []), ...unsaved, before]);
  const isAdding = typed !== null || (!isLoading && names.length === 0);
  return (
    <>
      {(isLoading || names.length > 0) && (
        <Picker
          label="Neutral venue"
          value={isAdding ? ADD_NEW : savedSpelling(names, value)}
          disabled={isLoading}
          onChange={(name) => {
            setTyped(name === ADD_NEW ? "" : null);
            onChange(name === ADD_NEW ? "" : name);
          }}
        >
          <option value="">{isLoading ? "Loading venues…" : "Choose a venue"}</option>
          {names.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
          <option value={ADD_NEW}>Add new venue…</option>
        </Picker>
      )}
      {isAdding && (
        <Input
          aria-label="New venue's name"
          placeholder="New venue's name"
          // Straight after choosing to add one.
          autoFocus={typed !== null}
          value={typed ?? ""}
          onChange={(event) => {
            setTyped(event.target.value);
            onChange(savedSpelling(names, event.target.value));
          }}
          maxLength={VENUE_NAME_MAX_LENGTH}
          autoComplete="off"
          autoCapitalize="words"
          className="h-12 text-base"
        />
      )}
    </>
  );
}

/** Said of a match that isn't at the home team's, so that nobody goes there. */
export function NeutralVenue({ venue, className = "" }: { venue: string; className?: string }) {
  return (
    <span className={`text-sm font-medium wrap-break-word ${className}`}>
      <MapPin aria-hidden className="mr-1 inline h-4 w-4 align-text-bottom text-primary" />
      Neutral venue: {venue}
    </span>
  );
}
