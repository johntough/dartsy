import { ChevronRight, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

interface MenuTileProps {
  icon: LucideIcon;
  label: string;
  /** Beneath the label: what's there. */
  detail: string;
  /** What tapping it does, said before the label by a screen reader ("Start"). None for a tile that only opens a screen. */
  action?: string;
  /** Whether to show the action on the tile too, for one that's out of the ordinary ("Resume"). */
  showAction?: boolean;
  onClick: () => void;
}

/** One choice in a tab that's a short menu (Practice, Stats): the whole tile is the button. */
export default function MenuTile({ icon: Icon, label, detail, action, showAction = false, onClick }: MenuTileProps) {
  return (
    <Button variant="outline" onClick={onClick} className="h-auto w-full justify-start gap-4 bg-card px-4 py-4 text-left shadow-md">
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
