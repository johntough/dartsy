import { Button } from "@/components/ui/button";
import { CONTACT_EMAIL } from "@/lib/site";
import { cn } from "@/lib/utils";

/**
 * How to get a code to create a tournament or a league (spec: creation-codes): on the welcome page, and smaller at the top
 * of the Tournaments and Leagues tabs, under Create.
 */
export default function AskForCode({ compact = false }: { compact?: boolean }) {
  return (
    <div className={cn("rounded-xl border bg-card text-card-foreground", compact ? "mb-4 p-4" : "p-7")}>
      <h2 className={cn("font-bold leading-tight", compact ? "text-lg" : "text-2xl")}>Want to run a tournament or league?</h2>
      <p className={cn("text-muted-foreground", compact ? "mb-3 mt-1" : "mb-5 mt-3")}>
        You&apos;ll need a code to create one while Dartsy is being tested. It&apos;s free: tell us about your club at{" "}
        {CONTACT_EMAIL} and we&apos;ll send you one.
      </p>
      <Button
        asChild
        variant={compact ? "outline" : "default"}
        className={cn("w-full sm:w-auto", compact ? "h-12 px-6 text-base" : "h-14 px-7 text-lg")}
      >
        <a href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("A code for Dartsy")}`}>Ask for a code</a>
      </Button>
    </div>
  );
}
