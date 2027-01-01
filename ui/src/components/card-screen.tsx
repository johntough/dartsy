import { ArrowLeft, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export interface CardScreenProps {
  icon: LucideIcon;
  title: string;
  /** What both Backs say: the one at the top only to a screen reader. None on a tab's first screen. */
  backLabel?: string;
  onBack?: () => void;
  /** Beside the title: a list's Create, a league's Share. */
  action?: React.ReactNode;
  /** The card's greatest width. */
  width?: string;
  /** Whether a long title takes another line, rather than being cut short. */
  wrapTitle?: boolean;
  children: React.ReactNode;
}

/**
 * The frame of every tournament and league screen, as the history screens have it: the title with a Back beside it at the
 * top, and another Back at the bottom, as a list or a bracket can be long. A tab's first screen has none.
 */
export default function CardScreen({
  icon: Icon,
  title,
  backLabel,
  onBack,
  action,
  width = "max-w-2xl",
  wrapTitle = false,
  children,
}: CardScreenProps) {
  return (
    <div className="flex w-full flex-1 flex-col items-center bg-secondary p-2 sm:p-4">
      <Card className={cn("w-full shadow-2xl", width)}>
        <CardHeader className="p-4 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <CardTitle className="flex min-w-0 items-center gap-3 text-xl sm:text-4xl">
              {/* On the smallest phones a title that wraps needs its room, or a long word is split. */}
              <Icon className={cn("h-8 w-8 shrink-0 text-primary sm:h-10 sm:w-10", wrapTitle && "max-[359px]:hidden")} />
              <h1 className={wrapTitle ? "min-w-0 wrap-break-word" : "truncate"}>{title}</h1>
            </CardTitle>
            {action}
            {onBack && (
              <Button onClick={onBack} variant="outline" size="icon" className="h-12 w-12 shrink-0">
                <ArrowLeft className="h-6 w-6" />
                <span className="sr-only">{backLabel}</span>
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="px-2 sm:px-6">
          {children}
          {onBack && (
            <div className="mt-8 flex justify-center pb-2">
              <Button onClick={onBack} className="h-14 px-8 text-lg max-[359px]:px-4">
                <ArrowLeft className="mr-2 h-5 w-5" />
                {backLabel}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
