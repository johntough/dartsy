import type { Metadata } from "next";
import { LeagueScreen } from "@/components/league-pages";

// Players' names are on it, so it isn't for search engines (spec: leagues, D38).
export const metadata: Metadata = { title: "League | Dartsy", robots: { index: false } };

export default LeagueScreen;
