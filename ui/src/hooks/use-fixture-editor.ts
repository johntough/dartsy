"use client";

import { useCallback, useEffect, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { hasStatus } from "@/lib/api-request";
import { type FixtureEdits, restoreEdits, storeEdits, withEdit, withoutEdit } from "@/lib/fixture-edits";
import type { Division, Fixture, League } from "@/lib/league";
import { fetchDivision, fetchLeague, saveFixtures, setSeasonStatus } from "@/lib/league-requests";

/** A season with its divisions, and the changes to their fixtures that aren't saved yet. */
export interface EditedSeason {
  league: League & { manage: NonNullable<League["manage"]> };
  season: League["seasons"][number];
  /** Division 1 first, as last saved. */
  divisions: Division[];
  edits: FixtureEdits;
}

export type FixtureEditorState =
  | { kind: "loading" }
  | { kind: "notFound" }
  | { kind: "notAllowed" }
  | { kind: "error" }
  | ({ kind: "ready" } & EditedSeason);

export type SaveOutcome = "saved" | "reloaded" | "failed";

/** "Division 2", or "Divisions 1 and 3". */
export function divisionNames(numbers: readonly number[]): string {
  return `${numbers.length === 1 ? "Division" : "Divisions"} ${new Intl.ListFormat("en-GB").format(numbers.map(String))}`;
}

/** The numbers of the divisions with unsaved changes. */
export const editedDivisions = (edits: FixtureEdits) => Object.keys(edits).map(Number);

/** The fixtures to show for a division: as edited, or as saved. */
export const fixturesOf = ({ edits }: Pick<EditedSeason, "edits">, { division, fixtures }: Division): readonly Fixture[] =>
  edits[division] ?? fixtures;

/**
 * Editing a season's fixtures (spec: leagues, D18, D36). Every division is loaded at once, being few and small, so moving
 * between them is instant and the editor knows whether the season can go live. Changes are kept on the device until
 * they're saved (lib/fixture-edits.ts). A division changed elsewhere first (409) is loaded again, and loses its changes.
 */
export function useFixtureEditor(leagueId: string, seasonId: string, subject: string) {
  const { toast } = useToast();
  const [state, setState] = useState<FixtureEditorState>({ kind: "loading" });
  const [isSaving, setIsSaving] = useState(false);

  const read = useCallback(async (): Promise<FixtureEditorState> => {
    try {
      const league = await fetchLeague(leagueId);
      const { manage } = league;
      if (manage === null) return { kind: "notAllowed" };
      const season = league.seasons.find((listed) => listed.seasonId === seasonId);
      if (season === undefined) return { kind: "notFound" };
      const divisions = await Promise.all(
        Array.from({ length: season.divisionCount }, (_, index) => fetchDivision(leagueId, seasonId, index + 1)),
      );
      const { edits, lost } = restoreEdits(seasonId, subject, divisions);
      storeEdits(seasonId, subject, divisions, edits);
      if (lost.length > 0) {
        toast({
          title: "These Fixtures Were Updated Elsewhere",
          description: `Your unsaved changes to ${divisionNames(lost)} were made to an older copy, so they've been dropped.`,
          variant: "destructive",
        });
      }
      return { kind: "ready", league: { ...league, manage }, season, divisions, edits };
    } catch (error) {
      console.error("Couldn't load the fixtures", error);
      return hasStatus(error, 404) ? { kind: "notFound" } : { kind: "error" };
    }
  }, [leagueId, seasonId, subject, toast]);

  useEffect(() => {
    let current = true;
    void read().then((loaded) => current && setState(loaded));
    return () => {
      current = false;
    };
  }, [read]);

  const load = async () => setState(await read());

  const retry = () => {
    setState({ kind: "loading" });
    void load();
  };

  /** Shows what's changed, keeping any edits on the device. */
  const show = (current: EditedSeason) => {
    storeEdits(seasonId, subject, current.divisions, current.edits);
    setState({ kind: "ready", ...current });
  };

  const failed = async (what: string, error: unknown): Promise<SaveOutcome> => {
    console.error(`Couldn't ${what}`, error);
    if (hasStatus(error, 409)) {
      toast({ title: "This Season Was Updated Elsewhere", description: "It's been reloaded: check it and try again." });
      await load();
      return "reloaded";
    }
    toast({ title: `Couldn't ${what}`, description: "Please try again.", variant: "destructive" });
    return "failed";
  };

  /** Saves each edited division: one at a time, as they share a season, and showing each as it's saved. */
  const saveEdits = async (season: EditedSeason): Promise<EditedSeason> => {
    let current = season;
    for (const division of season.divisions) {
      const fixtures = season.edits[division.division];
      if (fixtures === undefined) continue;
      const saved = await saveFixtures(leagueId, seasonId, division.division, fixtures, division.version);
      current = {
        ...current,
        divisions: current.divisions.map((other) => (other === division ? saved : other)),
        edits: withoutEdit(current.edits, division.division),
      };
      show(current);
    }
    return current;
  };

  const run = async (what: string, action: (season: EditedSeason) => Promise<void>): Promise<SaveOutcome> => {
    if (state.kind !== "ready") return "failed";
    setIsSaving(true);
    try {
      await action(state);
      return "saved";
    } catch (error) {
      return await failed(what, error);
    } finally {
      setIsSaving(false);
    }
  };

  return {
    state,
    isSaving,
    retry,
    edit: (division: Division, fixtures: readonly Fixture[]) => {
      if (state.kind === "ready") show({ ...state, edits: withEdit(state.edits, division, fixtures) });
    },
    save: () =>
      run("Save the Fixtures", async (season) => {
        await saveEdits(season);
      }),
    /** Saves anything unsaved first (D12). */
    goLive: () =>
      run("Go Live", async (season) => {
        const saved = await saveEdits(season);
        const league = await setSeasonStatus(leagueId, seasonId, "live", saved.league.manage.version);
        show({
          ...saved,
          league: { ...league, manage: league.manage! },
          season: league.seasons.find((listed) => listed.seasonId === seasonId)!,
        });
      }),
  };
}
