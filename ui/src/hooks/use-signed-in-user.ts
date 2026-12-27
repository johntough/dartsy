"use client";

import { useEffect, useState } from "react";
import { Hub } from "aws-amplify/utils";
import type { PlayerProfile } from "@/hooks/use-game";
import { authFetch, getAccessToken, MATCH_ENGINE_URL, RELOAD_USER, USER_CHANNEL } from "@/lib/auth";
import { readProfile } from "@/lib/match-responses";
import { useToast } from "@/hooks/use-toast";

/**
 * The signed-in user's stored profile, or null when signed out. A user signing in for the first time isn't registered
 * yet: GET /user/me returns 404, and PUT /user/me registers them (it's idempotent).
 */
async function loadSignedInUser(): Promise<PlayerProfile | null> {
  if (!(await getAccessToken())) {
    return null;
  }

  let response = await authFetch(`${MATCH_ENGINE_URL}/user/me`);
  if (response.status === 404) {
    response = await authFetch(`${MATCH_ENGINE_URL}/user/me`, { method: 'PUT' });
  }
  if (!response.ok) {
    throw new Error(`Loading the user failed: ${response.status}`);
  }

  return readProfile(await response.json());
}

/**
 * Keeps the signed-in state and profile in step with Cognito: loads the user on start, after the redirect back from
 * Cognito and when RELOAD_USER is sent, and shows signed out after a sign-out. Used once, by the page, so it keeps
 * listening whichever screen is showing (the header is hidden during a match). Returns whether it's known yet who's
 * signed in, if anyone: until then, a page that anyone can open doesn't know which way to show itself.
 */
export function useSignedInUser(
  setIsLoggedIn: (value: boolean) => void,
  setProfile: (profile: PlayerProfile) => void,
): boolean {
  const { toast } = useToast();
  const [isKnown, setIsKnown] = useState(false);

  useEffect(() => {
    const refresh = () => {
      loadSignedInUser()
          .then(userProfile => {
            if (!userProfile) {
              setIsLoggedIn(false);
              return;
            }
            setProfile(userProfile);
            setIsLoggedIn(true);
          })
          .catch(error => {
            // Signed in with Cognito, but match-engine couldn't load the profile. Without it the app can't save
            // matches, so show signed out; "Log in" loads it again (handleLogin) without another redirect.
            console.error("Could not load the signed-in user", error);
            setIsLoggedIn(false);
            toast({
              title: "Couldn't Load Your Profile",
              description: "You're signed in, but your profile couldn't be loaded. Select Login to try again.",
              variant: "destructive",
            });
          })
          .finally(() => setIsKnown(true));
    };

    refresh();

    const stopReload = Hub.listen(USER_CHANNEL, ({ payload }) => {
      if (payload.event === RELOAD_USER) {
        refresh();
      }
    });

    // After the redirect back from Cognito, the code exchange finishes after the first render: update then.
    const stopAuth = Hub.listen("auth", ({ payload }) => {
      switch (payload.event) {
        case "signInWithRedirect":
          refresh();
          break;
        case "signInWithRedirect_failure":
          console.error("Sign-in failed", payload.data);
          setIsLoggedIn(false);
          break;
        case "signedOut":
          setIsLoggedIn(false);
          break;
      }
    });

    return () => {
      stopReload();
      stopAuth();
    };
    // All three are stable (useState setters and the module-level toast), so this still subscribes once.
  }, [setIsLoggedIn, setProfile, toast]);
  return isKnown;
}
