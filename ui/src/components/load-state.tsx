import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/** While something loads, in its place. `what` is said to a screen reader: "Loading the league". */
export function Loading({ what }: { what: string }) {
  return (
    <div className="flex justify-center py-8" role="status" aria-label={`Loading ${what}`}>
      <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
    </div>
  );
}

/** When it couldn't be, with a way to try again. */
export function LoadFailed({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center gap-4 py-8 text-center">
      <p className="text-lg">{text}</p>
      <Button variant="outline" onClick={onRetry} className="h-12 px-6 text-base">
        Try again
      </Button>
    </div>
  );
}
