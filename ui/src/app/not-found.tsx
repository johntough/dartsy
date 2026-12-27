import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Page not found | Dartsy" };

/** An address with nothing at it. */
export default function NotFound() {
  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-secondary p-4 text-center">
      <img src="/images/dart.png" alt="" className="h-24 w-24" />
      <h1 className="text-3xl font-bold">Page not found</h1>
      <p className="max-w-md text-lg text-muted-foreground">
        There&apos;s nothing at this address. Check the link, or start again from the home page.
      </p>
      <Button asChild size="lg" className="h-14 px-8 text-lg">
        <Link href="/">Go to Dartsy</Link>
      </Button>
    </main>
  );
}
