"use client";

import { type ReactNode, useCallback, useState } from "react";
import { ChevronDown, ListOrdered, Share2, Target } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useApp } from "@/components/app-provider";
import CardScreen from "@/components/card-screen";
import DivisionTabs from "@/components/division-tabs";
import LeagueFinishPrompt from "@/components/league-finish-prompt";
import LeagueManage from "@/components/league-manage";
import { LeagueFixtures, LeagueResults } from "@/components/league-matches";
import LeagueResultDialog from "@/components/league-result-dialog";
import LeagueStats from "@/components/league-stats";
import LeagueTable from "@/components/league-table";
import { Loading, LoadFailed } from "@/components/load-state";
import PlayOffDialog from "@/components/play-off-dialog";
import PrivacyLink from "@/components/privacy-link";
import RearrangeDialog from "@/components/rearrange-dialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useHeadingFocus } from "@/hooks/use-heading-focus";
import { useDivision, useLeague, useLeagueChange } from "@/hooks/use-league";
import { useReloadOnReturn } from "@/hooks/use-reloadable";
import { useShare } from "@/hooks/use-share";
import { useToast } from "@/hooks/use-toast";
import { newFixtureId } from "@/lib/fixtures";
import { fixturesPath, type League, leaguePath, newSeasonPath, type PlayedDivision, type PlayOff, type Season } from "@/lib/league";
import { type LeagueTab, type LeagueView, matchCounts, STATUS_LABELS, viewFrom, viewPath, withSeason } from "@/lib/league-home";
import { deletePlayOff, saveFixture, savePlayOff, saveResult, type SavePlayOffRequest } from "@/lib/league-requests";
import { playOffInputs, resultDivision } from "@/lib/play-offs";

interface LeagueHomeProps {
  /** From the URL: an old address, or the league's ID, works too. */
  address: string;
  isSignedIn: boolean;
  /** Signs a visitor in, returning to this path on the site. */
  onLogIn: (returnTo: string) => void;
}

const TAB_LABELS: Record<LeagueTab, string> = { table: "Table", fixtures: "Fixtures", results: "Results", stats: "Stats" };

/**
 * A league's own page, the link that's shared (spec: leagues, D31-D34, D38, D45): one division of a season, as its table,
 * fixtures, results or stats. The same for someone who isn't signed in, but for an invitation to join; administrators can
 * enter results and manage it. What's showing is in the URL. Read again whenever the page is come back to.
 */
export default function LeagueHome({ address, isSignedIn, onLogIn }: LeagueHomeProps) {
  const { back } = useApp();
  const query = useSearchParams();
  const { state, reload, show, retry } = useLeague(address, !isSignedIn);
  useHeadingFocus(state.kind);
  const league = state.kind === "ready" ? state.value : null;
  const view = league && viewFrom(league, query);
  const division = useDivision(league?.leagueId ?? "", view?.season.seasonId, view?.division ?? 1, !isSignedIn);

  const reloadDivision = division.reload;
  const reloadAll = useCallback(() => Promise.all([reload(), reloadDivision()]), [reload, reloadDivision]);
  useReloadOnReturn(reloadAll);

  /** The way back, or, for a visitor, the privacy policy: players' names are on here. */
  const footer = !isSignedIn ? (
    <div className="mt-4 text-center">
      <PrivacyLink />
    </div>
  ) : (
    <div className="mt-6 flex justify-center">
      <Button variant="outline" className="h-12 px-6 text-base" onClick={() => back("/leagues")}>
        Back to Leagues
      </Button>
    </div>
  );

  if (league === null) {
    return (
      <CardScreen icon={ListOrdered} title="League">
        {state.kind === "loading" && <Loading what="the league" />}
        {state.kind === "error" && <LoadFailed text="The league couldn't be loaded." onRetry={retry} />}
        {state.kind === "notFound" && <NotFound isSignedIn={isSignedIn} onLogIn={() => onLogIn(leaguePath(address))} />}
        {footer}
      </CardScreen>
    );
  }
  return (
    <Home
      // An address that was changed, or another league.
      key={league.leagueId}
      address={address}
      league={league}
      view={view}
      division={division}
      onLeague={show}
      onReload={reloadAll}
    >
      {!isSignedIn && <JoinIn onSignIn={() => onLogIn("/practice")} />}
      {footer}
    </Home>
  );
}

/** The same whatever the reason, so that nobody can tell that a private league exists (D38). */
function NotFound({ isSignedIn, onLogIn }: { isSignedIn: boolean; onLogIn: () => void }) {
  if (isSignedIn) return <p className="py-8 text-center text-lg">This league isn&apos;t available. It may have been deleted, or not have started yet.</p>;
  return (
    <div className="flex flex-col items-center gap-4 py-8 text-center">
      <p className="text-lg">This league isn&apos;t available. If you have an account, log in to check.</p>
      <Button className="h-12 px-6 text-base" onClick={onLogIn}>
        Log in to check
      </Button>
    </div>
  );
}

/** For someone who isn't signed in (D39): in the page, never over the table they came for. */
function JoinIn({ onSignIn }: { onSignIn: () => void }) {
  return (
    <section aria-labelledby="joinIn" className="mx-1 mt-6 rounded-md border-2 border-primary/30 bg-primary/5 p-4">
      <h2 id="joinIn" className="text-lg font-semibold leading-snug">
        Practise for your next match
      </h2>
      <p className="mb-3 text-sm">Free games and stats on Dartsy.</p>
      <Button className="h-12 w-full text-base" onClick={onSignIn}>
        <Target aria-hidden />
        Sign in to play
      </Button>
    </section>
  );
}

interface HomeProps {
  address: string;
  league: League;
  /** Null when it has no season yet, which only its administrators see. */
  view: LeagueView | null;
  division: ReturnType<typeof useDivision>;
  onLeague: (league: League) => void;
  onReload: () => Promise<unknown>;
  /** Beneath it all. */
  children: ReactNode;
}

function Home({ address, league, view, division, onLeague, onReload, children }: HomeProps) {
  const { adjust, open, swap } = useApp();
  const { toast } = useToast();
  const share = useShare();
  const { isSaving, run } = useLeagueChange(onReload);
  // Kept while moving between divisions and seasons, and hidden again on the next visit (D24).
  const [showsDetail, setShowsDetail] = useState(false);
  const [enteringId, setEnteringId] = useState<string | null>(null);
  const [rearrangingId, setRearrangingId] = useState<string | null>(null);
  const [isFinishing, setIsFinishing] = useState(false);
  /** The play-off whose result is being entered, or which is being made (a new ID) or changed. */
  const [playOffAsk, setPlayOffAsk] = useState<{ playOffId: string; isResult: boolean } | null>(null);

  const isAdministrator = league.manage !== null;
  const isLive = view?.season.status === "live";
  const played = division.state.kind === "ready" ? division.state.value : null;
  const entering = isLive && played?.fixtures.find((fixture) => fixture.fixtureId === enteringId);
  const rearranging = isLive && played?.fixtures.find((fixture) => fixture.fixtureId === rearrangingId);
  const isFinished = isAdministrator && view?.season.status === "complete";
  const playOff = played?.playOffs.find(({ playOffId }) => playOffId === playOffAsk?.playOffId) ?? null;
  const askPlayOff = (playOffId: string, isResult: boolean) => setPlayOffAsk({ playOffId, isResult });
  const addPlayOff = () => askPlayOff(newFixtureId([]), false);
  const playOffActions = isFinished
    ? { onAdd: addPlayOff, onEnter: ({ playOffId }: PlayOff) => askPlayOff(playOffId, true), onEdit: ({ playOffId }: PlayOff) => askPlayOff(playOffId, false) }
    : undefined;
  const changePlayOff = (what: string, send: (playOffId: string) => Promise<PlayedDivision>) =>
    run(what, async () => {
      const saved = await send(playOffAsk!.playOffId);
      setPlayOffAsk(null);
      division.show(saved);
    });
  const putPlayOff = (what: string, request: Omit<SavePlayOffRequest, "expectedChangeId">) =>
    changePlayOff(what, (playOffId) =>
      savePlayOff(league.leagueId, played!, playOffId, { ...request, expectedChangeId: playOff?.manage?.changeId ?? null }),
    );
  const go = (next: LeagueView) => adjust(viewPath(address, league, next));

  const shareLeague = () =>
    share({
      title: league.name,
      path: leaguePath(league.address),
      copied: league.isPublic ? "Anyone can open it." : "Anyone signed in to Dartsy can open it.",
    });

  return (
    <CardScreen
      icon={ListOrdered}
      title={league.name}
      wrapTitle
      width="max-w-3xl"
      action={
        // Nobody else could open it until a season has gone live.
        league.seasons.some((season) => season.status !== "draft") && (
          <Button variant="outline" className="h-12 shrink-0 px-4 text-base" onClick={shareLeague}>
            <Share2 aria-hidden />
            <span className="max-[389px]:sr-only">Share</span>
          </Button>
        )
      }
    >
      <div className="space-y-3 px-1">
        {league.description !== "" && <p className="whitespace-pre-line px-1 text-muted-foreground wrap-break-word">{league.description}</p>}
        <div className="flex gap-2">
          {view !== null && <SeasonPicker league={league} season={view.season} onChange={(season) => go(withSeason(view, season))} />}
          {isAdministrator && (
            <LeagueManage
              league={league}
              season={view?.season ?? null}
              division={played}
              isFinishing={isFinishing}
              onFinishing={setIsFinishing}
              onAddPlayOff={addPlayOff}
              onLeague={(changed) => {
                onLeague(changed);
                // Its own page is at its new address now.
                if (changed.address !== league.address) swap(leaguePath(changed.address));
              }}
              onDivision={division.show}
              onReload={onReload}
            />
          )}
        </div>
        {view === null ? (
          <div className="flex flex-col items-center gap-4 py-8 text-center">
            <p className="text-lg text-muted-foreground">No seasons yet. Create the first, then add its fixtures.</p>
            <Button className="h-14 px-6 text-lg" onClick={() => open(newSeasonPath(league.leagueId))}>
              Create a season
            </Button>
          </div>
        ) : (
          <>
            {view.season.status === "draft" && (
              <Notice text="This season is a draft, so only the league's administrators can see it.">
                <Button variant="outline" className="h-11" onClick={() => open(fixturesPath(league.leagueId, view.season.seasonId))}>
                  Edit fixtures
                </Button>
              </Notice>
            )}
            {isAdministrator && isLive && played !== null && played.season.seasonId === view.season.seasonId && matchCounts([played]).unplayed === 0 && (
              <LeagueFinishPrompt leagueId={league.leagueId} season={view.season} division={played.division} onFinish={() => setIsFinishing(true)} />
            )}
            <DivisionTabs count={view.season.divisionCount} names={view.season.divisionNames} division={view.division} onChange={(number) => go({ ...view, division: number })} />
            <Tabs value={view.tab} onValueChange={(tab) => go({ ...view, tab: tab as LeagueTab })} className="-mx-1">
              <TabsList className="mx-1 flex h-auto rounded-none border-b bg-transparent p-0">
                {Object.entries(TAB_LABELS).map(([tab, label]) => (
                  <TabsTrigger
                    key={tab}
                    value={tab}
                    className="-mb-px h-11 flex-1 rounded-none border-b-2 border-transparent px-1 text-base data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-primary data-[state=active]:shadow-none"
                  >
                    {label}
                  </TabsTrigger>
                ))}
              </TabsList>
              <TabsContent value={view.tab} className="pt-1">
                {division.state.kind === "loading" && <Loading what="the division" />}
                {(division.state.kind === "error" || division.state.kind === "notFound") && (
                  <LoadFailed text="This division couldn't be loaded." onRetry={division.retry} />
                )}
                {played !== null && (
                  <>
                    {view.tab === "table" && <LeagueTable division={played} showsDetail={showsDetail} onShowDetail={setShowsDetail} />}
                    {view.tab === "fixtures" && (
                      <LeagueFixtures
                        division={played}
                        divisionNames={view.season.divisionNames}
                        onEnter={isAdministrator && isLive ? (fixture) => setEnteringId(fixture.fixtureId) : undefined}
                        onRearrange={isAdministrator && isLive ? (fixture) => setRearrangingId(fixture.fixtureId) : undefined}
                        playOffs={playOffActions}
                      />
                    )}
                    {view.tab === "results" && (
                      <LeagueResults
                        division={played}
                        divisionNames={view.season.divisionNames}
                        onEnter={isAdministrator && isLive ? (fixture) => setEnteringId(fixture.fixtureId) : undefined}
                        playOffs={playOffActions}
                      />
                    )}
                    {view.tab === "stats" && <LeagueStats key={`${view.season.seasonId}/${view.division}`} division={played} />}
                  </>
                )}
              </TabsContent>
            </Tabs>
          </>
        )}
      </div>
      {children}

      {entering && (
        <LeagueResultDialog
          // One entered elsewhere meanwhile is shown in place of what was being entered (D23).
          key={`${entering.fixtureId}/${played!.results.find((result) => result.fixtureId === entering.fixtureId)?.manage?.changeId}`}
          division={played!}
          fixture={entering}
          isPublic={league.isPublic}
          isSaving={isSaving}
          onSave={(result, changeId) =>
            run(result === null ? "Clear the Result" : "Save the Result", async () => {
              const saved = await saveResult(league.leagueId, played!, entering.fixtureId, result, changeId);
              setEnteringId(null);
              division.show(saved);
            })
          }
          onClose={() => setEnteringId(null)}
        />
      )}
      {rearranging && (
        <RearrangeDialog
          // As it is now, if it was changed elsewhere meanwhile.
          key={`${rearranging.fixtureId}/${played!.version}`}
          leagueId={league.leagueId}
          season={view!.season}
          division={played!}
          fixture={rearranging}
          isBusy={isSaving}
          onSave={async (changed, what, done) => {
            const outcome = await run(what, async () => {
              const saved = await saveFixture(league.leagueId, played!, changed);
              setRearrangingId(null);
              division.show(saved);
            });
            if (outcome === "saved") toast({ title: done });
          }}
          onClose={() => setRearrangingId(null)}
        />
      )}
      {isFinished && played !== null && playOffAsk !== null && !playOffAsk.isResult && (
        <PlayOffDialog
          key={`${playOffAsk.playOffId}/${playOff?.manage?.changeId}`}
          leagueId={league.leagueId}
          season={view!.season}
          division={played}
          playOff={playOff}
          isBusy={isSaving}
          onSave={async (inputs) => {
            const outcome = await putPlayOff(playOff === null ? "Add the Play-Off" : "Save the Play-Off", { ...inputs, result: playOff?.result ?? null });
            if (outcome !== "saved" || playOff !== null) return;
            toast({ title: "Play-Off Added" });
            // Where it can be seen, if neither team is in the division showing.
            const divisions = [inputs.homeId, inputs.awayId].map((side) => Number(side.split("/")[0]));
            go({ ...view!, tab: "fixtures", division: divisions.includes(view!.division) ? view!.division : divisions[0]! });
          }}
          onDelete={() => changePlayOff("Delete the Play-Off", (playOffId) => deletePlayOff(league.leagueId, played, playOffId))}
          onClose={() => setPlayOffAsk(null)}
        />
      )}
      {isFinished && playOff !== null && playOffAsk!.isResult && (
        <LeagueResultDialog
          key={`${playOff.playOffId}/${playOff.manage?.changeId}`}
          division={resultDivision(played!, playOff)}
          fixture={{ fixtureId: playOff.playOffId, date: playOff.date, homeId: playOff.home.teamId, awayId: playOff.away.teamId }}
          isPublic={league.isPublic}
          isSaving={isSaving}
          onSave={(result) => putPlayOff(result === null ? "Clear the Result" : "Save the Result", { ...playOffInputs(playOff), result })}
          onClose={() => setPlayOffAsk(null)}
        />
      )}
    </CardScreen>
  );
}

function Notice({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-muted p-3">
      <p className="min-w-48 flex-1 text-sm">{text}</p>
      {children}
    </div>
  );
}

/** The device's own picker, latest season first. */
function SeasonPicker({ league, season, onChange }: { league: League; season: Season; onChange: (season: Season) => void }) {
  return (
    <div className="relative min-w-0 flex-1">
      <select
        aria-label="Season"
        value={season.seasonId}
        onChange={(event) => onChange(league.seasons.find((other) => other.seasonId === event.target.value)!)}
        className="h-12 w-full appearance-none truncate rounded-md border border-input bg-background pl-3 pr-8 text-base font-semibold ring-offset-background focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        {league.seasons.toReversed().map((other) => (
          <option key={other.seasonId} value={other.seasonId}>
            {other.name} · {STATUS_LABELS[other.status]}
          </option>
        ))}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 top-4 h-4 w-4 text-muted-foreground" />
    </div>
  );
}
