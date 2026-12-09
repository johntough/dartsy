
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { BarChart3, HelpCircle, LogIn, LogOut, RotateCcw, User } from "lucide-react";
import type { PlayerProfile } from "@/hooks/use-game";
import {useEffect} from "react";
import { Hub } from "aws-amplify/utils";
import { authFetch, getAccessToken, MATCH_ENGINE_URL, RELOAD_USER, USER_CHANNEL } from "@/lib/auth";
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

  const json = await response.json();
  return {
    id: json.id,
    name: json.name,
    email: json.email,
    idpSubject: json.idpSubject,
    location: json.location
  };
}

interface HeaderProps {
  onNewGame?: () => void;
  showAverage: boolean;
  onToggleAverage: () => void;
  isGameInProgress: boolean;
  isLoggedIn: boolean;
  setIsLoggedIn: (value: boolean) => void;
  profile: PlayerProfile;
  setProfile: (profile: PlayerProfile) => void;
  onLogin: () => void;
  onLogout: () => void;
  onToggleProfile: () => void;
  onToggleLifetimeStats: () => void;
  onToggleHowToPlay: () => void;
}

export default function Header({ 
  onNewGame, 
  showAverage, 
  onToggleAverage, 
  isGameInProgress, 
  isLoggedIn,
  setIsLoggedIn,
  profile,
  setProfile,
  onLogin, 
  onLogout,
  onToggleProfile,
  onToggleLifetimeStats,
  onToggleHowToPlay,
}: HeaderProps) {
  const { toast } = useToast();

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
          });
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
  }, []);

  return (
    <header className="flex w-full items-center justify-between bg-card p-4 text-card-foreground shadow-md border-b">
      <div className="flex items-center gap-4">
        {isGameInProgress && onNewGame && (
            <Button variant="outline" size="icon" onClick={onNewGame} aria-label="Reset Game" disabled={!isLoggedIn} className="h-12 w-12">
                <RotateCcw className="h-6 w-6" />
            </Button>
        )}
        <h1 className="text-xl font-bold">{isLoggedIn ? `Welcome` : 'Dartsy'}</h1>
        {isLoggedIn && (
           <Button variant="ghost" onClick={onToggleProfile} className="h-auto p-2">
             <div className="flex items-center gap-2">
                  <span className="text-xl font-bold text-primary">{profile.name}</span>
                  <User className="h-6 w-6 text-muted-foreground" />
              </div>
           </Button>
        )}
      </div>
      <div className="flex items-center gap-4">
        {isGameInProgress && (
          <div className="flex items-center space-x-2">
              <Switch id="average-toggle" checked={showAverage} onCheckedChange={onToggleAverage} />
              <Label htmlFor="average-toggle">Show Avg</Label>
          </div>
        )}
        <Button variant="outline" onClick={onToggleHowToPlay} className="h-14 px-6 text-lg">
          <HelpCircle className="mr-2 h-5 w-5" />
          How to Play
        </Button>
         {isLoggedIn && (
           <Button variant="outline" onClick={onToggleLifetimeStats} className="h-14 px-6 text-lg">
            <BarChart3 className="mr-2 h-5 w-5" />
            Lifetime Stats
          </Button>
        )}
        {isLoggedIn ? (
           <Button variant="outline" onClick={onLogout} className="h-14 px-6 text-lg">
            <LogOut className="mr-2 h-5 w-5" />
            Logout
          </Button>
        ) : (
          <Button variant="outline" onClick={onLogin} className="h-14 px-6 text-lg">
            <LogIn className="mr-2 h-5 w-5" />
            Login
          </Button>
        )}
      </div>
    </header>
  );
}
