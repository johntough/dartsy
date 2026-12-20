import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { CardHeader } from "@/components/ui/card";

interface ScreenHeadingProps {
  icon: LucideIcon;
  title: string;
  /** On the right: the small button that leaves the screen (Back, or a cross). */
  children?: ReactNode;
}

/** A card screen's heading, as the history screens have it: its icon and title on the left, a small button on the right. */
export default function ScreenHeading({ icon: Icon, title, children }: ScreenHeadingProps) {
  return (
    <CardHeader className="p-4 sm:p-6">
      <div className="flex min-h-12 items-center justify-between gap-3">
        <h1 className="flex items-center gap-3 text-xl font-semibold leading-none tracking-tight sm:text-2xl">
          <Icon className="h-8 w-8 shrink-0 text-primary" />
          {title}
        </h1>
        {children}
      </div>
    </CardHeader>
  );
}
