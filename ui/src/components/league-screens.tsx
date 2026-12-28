"use client";

import type { ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useApp } from "@/components/app-provider";
import FixtureEditor from "@/components/fixture-editor";
import LeagueWizard from "@/components/league-wizard";
import SeasonWizard from "@/components/season-wizard";
import { TaskScreen } from "@/components/tab-screen";
import { Button } from "@/components/ui/button";
import { useFixtureEditor } from "@/hooks/use-fixture-editor";
import { useHeadingFocus } from "@/hooks/use-heading-focus";
import { useLeague } from "@/hooks/use-league";
import { fixturesPath, leaguePath, MAX_SEASONS } from "@/lib/league";

/*
 * Setting up a league (spec: leagues): the full-screen tasks under /leagues. Leaving one goes back to where it was opened
 * from, or, with nowhere to go back to, to the league's page.
 */

const LEAGUES = "/leagues";

/** Making a league (/leagues/new). Its page takes its place, with Create a season. */
export function NewLeagueScreen() {
  const { swap, back } = useApp();
  return (
    <TaskScreen>
      <LeagueWizard onCreated={(league) => swap(leaguePath(league.address))} onCancel={() => back(LEAGUES)} />
    </TaskScreen>
  );
}

/** Making a season (/leagues/season/new?id=…). The fixture editor takes its place. */
export function NewSeasonScreen() {
  const leagueId = useSearchParams().get("id") ?? "";
  return (
    <TaskScreen>
      <NewSeason key={leagueId} leagueId={leagueId} />
    </TaskScreen>
  );
}

function NewSeason({ leagueId }: { leagueId: string }) {
  const { swap, back } = useApp();
  const { state, retry, reload } = useLeague(leagueId);
  useHeadingFocus(state.kind);
  if (state.kind !== "ready") return <Unready kind={state.kind} what="league" onRetry={retry} />;
  const league = state.value;
  if (league.manage === null) return <Message text="Only a league's administrators can create its seasons." />;
  const draft = league.seasons.find((season) => season.status === "draft");
  if (draft !== undefined) {
    return (
      <Message text={`${draft.name} is still a draft. Take it live before creating another season.`}>
        <Button className="h-12 px-5 text-base" onClick={() => swap(fixturesPath(leagueId, draft.seasonId))}>
          Edit its fixtures
        </Button>
      </Message>
    );
  }
  if (league.seasons.length >= MAX_SEASONS) return <Message text={`${league.name} has had ${MAX_SEASONS} seasons, the most a league can have.`} />;
  return (
    <SeasonWizard
      league={{ ...league, manage: league.manage }}
      onCreated={(seasonId) => swap(fixturesPath(leagueId, seasonId))}
      onStale={reload}
      onCancel={() => back(leaguePath(league.address))}
    />
  );
}

/** Editing a season's fixtures (/leagues/season/fixtures?id=…&season=…). */
export function FixturesScreen() {
  const query = useSearchParams();
  const leagueId = query.get("id") ?? "";
  const seasonId = query.get("season") ?? "";
  return (
    <TaskScreen>
      <Fixtures key={seasonId} leagueId={leagueId} seasonId={seasonId} />
    </TaskScreen>
  );
}

function Fixtures({ leagueId, seasonId }: { leagueId: string; seasonId: string }) {
  const { game, back } = useApp();
  const { state, isSaving, retry, edit, save, goLive } = useFixtureEditor(leagueId, seasonId, game.profile.idpSubject);
  useHeadingFocus(state.kind);
  if (state.kind === "notAllowed") return <Message text="Only a league's administrators can edit its fixtures." />;
  if (state.kind !== "ready") return <Unready kind={state.kind} what="season" onRetry={retry} />;
  return <FixtureEditor season={state} isSaving={isSaving} onEdit={edit} onSave={save} onGoLive={goLive} onClose={() => back(leaguePath(state.league.address))} />;
}

function Unready({ kind, what, onRetry }: { kind: "loading" | "notFound" | "error"; what: string; onRetry: () => void }) {
  if (kind === "loading") return <Message text="Loading…" />;
  if (kind === "notFound") return <Message text={`This ${what} doesn't exist. It may have been deleted.`} />;
  return (
    <Message text={`Couldn't load the ${what}.`}>
      <Button className="h-12 px-5 text-base" onClick={onRetry}>
        Try Again
      </Button>
    </Message>
  );
}

/** In place of a task that can't be done, with a way out. */
function Message({ text, children }: { text: string; children?: ReactNode }) {
  const { back } = useApp();
  return (
    <main className="flex min-h-[100dvh] w-full flex-col items-center justify-center gap-6 bg-secondary p-4 text-center">
      <div className="max-w-md text-xl" role="status">
        <h1>{text}</h1>
      </div>
      <div className="flex gap-3">
        <Button variant="outline" className="h-12 px-5 text-base" onClick={() => back(LEAGUES)}>
          Back
        </Button>
        {children}
      </div>
    </main>
  );
}
