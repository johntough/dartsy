"use client";

import { useApp } from "@/components/app-provider";
import { GameSetupWizard } from "@/components/game-setup-wizard";
import { TaskScreen } from "@/components/tab-screen";

/**
 * Setting up a match (/new-match). It stays open until match-engine has created the match, so a failure leaves the
 * player where they can try again; then the match takes its place, so Back from the match goes to Play.
 */
export default function NewMatchScreen() {
  const { game, swap, back } = useApp();
  return (
    <TaskScreen>
      <GameSetupWizard
        onSetupComplete={async (config) => {
          if (await game.handleSetupComplete(config)) swap("/match");
        }}
        onCancel={() => back("/")}
        playerProfile={game.profile}
      />
    </TaskScreen>
  );
}
