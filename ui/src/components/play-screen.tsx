"use client";

import { useEffect } from "react";
import { ChevronRight, CircleDot, Crosshair, Flag, Plus, Target } from "lucide-react";
import { useApp } from "@/components/app-provider";
import TabScreen from "@/components/tab-screen";
import { Button } from "@/components/ui/button";
import WelcomePage from "@/components/welcome-page";
import * as bobs27Rules from "@/lib/bobs-27";
import { cricketBotLevel } from "@/lib/bot/cricket-levels";
import * as cricketRules from "@/lib/cricket";
import { formatCheckoutPercentage } from "@/lib/doubles";
import * as finish121Rules from "@/lib/finish-121";
import { isFinished, targetDouble } from "@/lib/round-the-board";

/**
 * Play, the first tab: the logo, title and tagline, as the home screen had them, then what to pick up (a match or a practice game in progress), a new match, and three of the
 * player's lifetime stats, loaded afresh each time it's shown. Signed out, it's the welcome page, which is
 * also what the server sends, so search engines read it. A player opening the app sees the logo until it's known who they
 * are, not the welcome page first (lib/session-script.ts).
 */
export default function PlayScreen() {
  const { game, isUserKnown, roundTheBoard, bobs27, finish121, cricket, open } = useApp();
  const { isLoggedIn, handleLogin, loadLifetimeStats } = game;

  useEffect(() => {
    if (isLoggedIn) void loadLifetimeStats();
  }, [isLoggedIn, loadLifetimeStats]);

  if (!isLoggedIn) {
    return (
      <>
        <div className={isUserKnown ? undefined : "returning:hidden"}>
          <WelcomePage onLogin={handleLogin} />
        </div>
        {!isUserKnown && <Opening />}
      </>
    );
  }

  return (
    <TabScreen>
      {/* The title in the middle of the room the actions leave, and the actions at the bottom, by the thumb and the bar.
          On a short screen (a phone on its side) the title takes only its own height, and the page scrolls. */}
      <div className="flex w-full max-w-2xl flex-1 flex-col p-4">
        <div className="flex flex-1 flex-col items-center justify-center space-y-2 py-6 text-center">
          {/* Decorative: the title beside it says what it is. */}
          <img src="/images/dart.png" alt="" className="h-24 w-24 sm:h-28 sm:w-28" />
          <h1 className="text-3xl font-bold sm:text-4xl">Welcome to Dartsy</h1>
          <p className="text-balance text-lg text-muted-foreground sm:text-xl">Play darts. Run tournaments. Manage leagues.</p>
        </div>
        <div className="space-y-4">
          <MatchResumeCard />
          {roundTheBoard.canResume && roundTheBoard.game !== null && (
            <ResumeCard
              icon={<Crosshair className="h-7 w-7" aria-hidden />}
              title="Round the Board"
              detail={
                isFinished(roundTheBoard.game)
                  ? "Finished: not saved yet"
                  : `Throwing at double ${targetDouble(roundTheBoard.game)}`
              }
              action="Resume Round the Board"
              onResume={() => {
                roundTheBoard.open();
                open("/practice/round-the-board");
              }}
            />
          )}
          {bobs27.canResume && bobs27.game !== null && (
            <ResumeCard
              icon={<Target className="h-7 w-7" aria-hidden />}
              title="Bob's 27"
              detail={
                bobs27Rules.isFinished(bobs27.game)
                  ? "Finished: not saved yet"
                  : `On ${bobs27Rules.scoreOf(bobs27.game.hits)}, throwing at ${bobs27Rules.targetName(bobs27.game.hits.length + 1).toLowerCase()}`
              }
              action="Resume Bob's 27"
              onResume={() => {
                bobs27.open();
                open("/practice/bobs-27");
              }}
            />
          )}
          {finish121.canResume && finish121.game !== null && (
            <ResumeCard
              icon={<Flag className="h-7 w-7" aria-hidden />}
              title="121 Finish"
              detail={
                finish121Rules.isFinished(finish121.game)
                  ? "Finished: not saved yet"
                  : `On ${finish121Rules.standingOf(finish121.game.attempts).target}, base ${finish121Rules.standingOf(finish121.game.attempts).base}`
              }
              action="Resume 121 Finish"
              onResume={() => {
                finish121.open();
                open("/practice/121-finish");
              }}
            />
          )}
          {cricket.canResume && cricket.game !== null && (
            <ResumeCard
              icon={<CircleDot className="h-7 w-7" aria-hidden />}
              title="Cricket"
              detail={
                cricketRules.isFinished(cricket.game)
                  ? "Finished: not saved yet"
                  : `Against ${cricketBotLevel(cricket.game.botLevel).label} bot: you ${cricketRules.standingOf(cricket.game).player.points}, bot ${cricketRules.standingOf(cricket.game).bot.points}`
              }
              action="Resume Cricket"
              onResume={() => {
                cricket.open();
                open("/practice/cricket");
              }}
            />
          )}
          <Button onClick={() => open("/new-match")} className="h-20 w-full text-2xl">
            <Plus className="mr-2 h-7 w-7" />
            New Match
          </Button>
          <StatTiles />
        </div>
      </div>
    </TabScreen>
  );
}

/** The match in progress, or just won, to go back to: none while a stored one is still being restored. */
function MatchResumeCard() {
  const { game, open } = useApp();
  const { isGameStarted, gameConfig, matchWinner, scores, player1Name, player2Name } = game;
  if (!isGameStarted || gameConfig === null) return null;
  const legs = `${gameConfig.legsWon.player1}–${gameConfig.legsWon.player2}`;
  return (
    <ResumeCard
      icon={<Target className="h-7 w-7" aria-hidden />}
      title={`${player1Name} v ${player2Name}`}
      detail={
        matchWinner === null
          ? `${gameConfig.initialScore} · Best of ${gameConfig.legs} · Legs ${legs} · ${scores.player1} to ${scores.player2}`
          : `Won by ${matchWinner === "player1" ? player1Name : player2Name}, ${legs}`
      }
      action={matchWinner === null ? "Resume Match" : "See the Match Stats"}
      onResume={() => open("/match")}
    />
  );
}

interface ResumeCardProps {
  icon: React.ReactNode;
  title: string;
  detail: string;
  /** What the card does, at its top: the whole card is the button. */
  action: string;
  onResume: () => void;
}

function ResumeCard({ icon, title, detail, action, onResume }: ResumeCardProps) {
  return (
    <button
      type="button"
      onClick={onResume}
      className="flex w-full items-center gap-4 rounded-lg border-2 border-primary bg-card p-4 text-left shadow-md hover:bg-muted/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        {/* Spaced, so the button's name (read from its text) reads as words. */}
        <span className="block text-sm font-semibold uppercase tracking-wide text-primary">{action}</span>{" "}
        <span className="block truncate text-lg font-bold">{title}</span>{" "}
        <span className="block truncate text-muted-foreground">{detail}</span>
      </span>
      <ChevronRight className="h-6 w-6 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  );
}

/** Three lifetime stats, each opening the lifetime stats under Stats. A dash until they've loaded, or with nothing to show. */
function StatTiles() {
  const { game, open } = useApp();
  const stats = game.lifetimeStats;
  const tiles = [
    { label: "3-Dart Average", value: stats === null || stats.lifetimeAverage === 0 ? "-" : stats.lifetimeAverage.toFixed(2) },
    {
      label: "Checkout %",
      // Just the percentage: the hits and darts are on the Stats tab.
      value: stats === null ? "-" : formatCheckoutPercentage(stats.doublesHit, stats.dartsAtDouble).split(" ")[0]!,
    },
    { label: "180s", value: stats === null ? "-" : String(stats.oneHundredEightyScores) },
  ];
  return (
    <section aria-label="Your stats">
      <ul className="grid grid-cols-3 gap-3">
        {tiles.map((tile) => (
          <li key={tile.label}>
            <button
              type="button"
              onClick={() => open("/stats/lifetime")}
              className="flex h-full w-full flex-col items-center justify-center gap-1 rounded-lg border bg-card p-3 text-center text-card-foreground shadow-sm hover:bg-muted/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="text-2xl font-bold text-primary tabular-nums sm:text-3xl">{tile.value}</span>
              <span className="text-xs text-muted-foreground sm:text-sm">{tile.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** While it's found out who's signed in, if someone may be: the logo alone. */
function Opening() {
  return (
    <div className="hidden min-h-[100dvh] items-center justify-center bg-secondary returning:flex" role="status" aria-label="Opening Dartsy">
      <img src="/images/dart.png" alt="" className="h-24 w-24" />
    </div>
  );
}
