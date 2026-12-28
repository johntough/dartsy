import { cn } from "@/lib/utils";
import { type Picture, PICTURE_WIDTH } from "@/lib/pictures";

/**
 * The top of a phone showing a screen of the app, cut off at the bottom. There's a picture for each theme: lazy, so the
 * one that isn't showing isn't fetched.
 */
export default function AppPicture({ picture: { name, height, alt }, className }: { picture: Picture; className?: string }) {
  return (
    <div className={cn("mx-auto w-full shrink-0 overflow-hidden rounded-t-[1.75rem] border-8 border-b-0 border-slate-900 dark:border-slate-950", className)}>
      {(["light", "dark"] as const).map((theme) => (
        <img
          key={theme}
          src={`/images/app/${name}-${theme}.webp`}
          alt={alt}
          width={PICTURE_WIDTH}
          height={height}
          loading="lazy"
          className={cn("h-auto w-full", theme === "light" ? "block dark:hidden" : "hidden dark:block")}
        />
      ))}
    </div>
  );
}
