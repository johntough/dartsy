"use client";

import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

/**
 * Dark mode, labelled, for the profile and the game menus. It changes the colours straight away and is kept on this
 * device, not with the profile.
 */
export default function DarkModeSwitch({ id, className }: { id: string; className?: string }) {
  const [theme, setTheme] = useTheme();
  return (
    <div className={cn("flex items-center justify-between gap-4", className)}>
      <Label htmlFor={id} className="text-lg font-medium">
        Dark mode
      </Label>
      <Switch id={id} checked={theme === "dark"} onCheckedChange={(on) => setTheme(on ? "dark" : "light")} />
    </div>
  );
}

/**
 * Dark mode as a single button, a moon or a sun, for board mode: it has no menu to hold the switch. Still a switch to
 * a screen reader, named as the others are.
 */
export function DarkModeButton({ className }: { className?: string }) {
  const [theme, setTheme] = useTheme();
  const isDark = theme === "dark";
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      role="switch"
      aria-checked={isDark}
      aria-label="Dark mode"
      onClick={() => setTheme(isDark ? "light" : "dark")}
      className={cn("h-10 w-10 shrink-0 [&_svg]:size-5", className)}
    >
      {isDark ? <Sun /> : <Moon />}
    </Button>
  );
}
