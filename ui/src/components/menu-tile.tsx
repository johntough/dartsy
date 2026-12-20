import { ChevronRight, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface MenuTileProps {
  icon: LucideIcon;
  label: string;
  /** Beneath the label: what's there. */
  detail: string;
  /** What tapping it does, said before the label by a screen reader ("Start"). None for a tile that only opens a screen. */
  action?: string;
  /** Whether to show the action on the tile too, for one that's out of the ordinary ("Resume"). */
  showAction?: boolean;
  /** For a choice: whether it's the one chosen, outlined when it is. */
  pressed?: boolean;
  onClick: () => void;
}

/** One choice in a short menu (the Practice and Stats tabs, a match's opponent): the whole tile is the button. */
export default function MenuTile({ icon: Icon, label, detail, action, showAction = false, pressed, onClick }: MenuTileProps) {
  return (
    <Button
      variant="outline"
      onClick={onClick}
      aria-pressed={pressed}
      className={cn(
        "h-auto w-full justify-start gap-4 bg-card px-4 py-4 text-left shadow-md",
        pressed && "border-primary ring-2 ring-primary",
      )}
    >
      {/* Important: Button sizes every icon in it, and would win. */}
      <Icon className="size-7! text-primary" />
      {/* Spaced, so the button's name (read from its text, all of it, for voice control) reads as words. */}
      <span className="min-w-0 flex-1 whitespace-normal">
        {action !== undefined && <span className="sr-only">{action} </span>}
        <span className="block text-lg font-semibold">{label}</span>{" "}
        <span className="block text-sm font-normal text-muted-foreground">{detail}</span>
      </span>
      {showAction && (
        <span aria-hidden className="shrink-0 rounded-full bg-primary px-3 py-0.5 text-sm font-semibold text-primary-foreground">
          {action}
        </span>
      )}
      <ChevronRight className="size-5! text-muted-foreground" />
    </Button>
  );
}
