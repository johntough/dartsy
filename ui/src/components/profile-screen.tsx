"use client";

import { useApp } from "@/components/app-provider";
import ProfilePage from "@/components/profile-page";
import { TaskScreen } from "@/components/tab-screen";

/** The player's profile (/profile), from the name in the header: full screen, back to where it was opened. */
export default function ProfileScreen() {
  const { game, back } = useApp();
  return (
    <TaskScreen returnTo="/profile">
      <ProfilePage
        profile={game.profile}
        setProfile={game.setProfile}
        onSave={async (saved) => {
          await game.handleSaveProfile(saved);
          back("/");
        }}
        onCancel={() => back("/")}
        onTournamentEmails={game.handleTournamentEmails}
        onDeleteAccount={game.handleDeleteAccount}
      />
    </TaskScreen>
  );
}
