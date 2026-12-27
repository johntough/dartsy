"use client";

import { useCallback, useState } from "react";
import { ChevronRight, ListOrdered, Plus, Search } from "lucide-react";
import CardScreen from "@/components/card-screen";
import { Loading, LoadFailed } from "@/components/load-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLoaded } from "@/hooks/use-loaded";
import { LEAGUE_NAME_MAX_LENGTH } from "@/lib/league";
import { matchLeagues, summaryText } from "@/lib/league-home";
import { fetchLeagues, type LeagueList as List } from "@/lib/league-requests";

interface LeagueListProps {
  list: List;
  onList: (list: List) => void;
  onOpen: (address: string) => void;
  onCreate: () => void;
}

const LISTS: { list: List; label: string; empty: string }[] = [
  { list: "active", label: "Active", empty: "No leagues have a live season right now." },
  { list: "finished", label: "Finished", empty: "No finished leagues yet." },
  { list: "mine", label: "Mine", empty: "Leagues you create or help to run will appear here." },
];

/**
 * The Leagues tab's first screen (spec: leagues, D2-D4), with Create beside its title: leagues with a live season, those
 * whose last one has finished, and the player's own. Each list is loaded whole, and searched in the browser.
 */
export default function LeagueList({ list, onList, onOpen, onCreate }: LeagueListProps) {
  const [query, setQuery] = useState("");
  return (
    <CardScreen
      icon={ListOrdered}
      title="Leagues"
      action={
        <Button onClick={onCreate} className="h-12 shrink-0 px-4 text-base">
          <Plus className="mr-1 h-5 w-5" />
          Create
        </Button>
      }
    >
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          aria-label="Search leagues"
          placeholder="Search leagues"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          maxLength={LEAGUE_NAME_MAX_LENGTH}
          className="h-12 pl-10 text-lg"
        />
      </div>
      <Tabs value={list} onValueChange={(value) => onList(value as List)}>
        <TabsList className="mb-4 grid h-12 w-full grid-cols-3">
          {LISTS.map(({ list: value, label }) => (
            <TabsTrigger key={value} value={value} className="h-full text-base">
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={list}>
          <Leagues key={list} list={list} query={query} onOpen={onOpen} />
        </TabsContent>
      </Tabs>
    </CardScreen>
  );
}

function Leagues({ list, query, onOpen }: { list: List; query: string; onOpen: (address: string) => void }) {
  const load = useCallback(() => fetchLeagues(list), [list]);
  const { state, retry } = useLoaded(load);
  if (state.kind === "loading") return <Loading what="the leagues" />;
  if (state.kind === "error") return <LoadFailed text="The leagues couldn't be loaded." onRetry={retry} />;
  const shown = matchLeagues(state.value, query);
  if (shown.length === 0) {
    return (
      <p className="py-8 text-center text-lg text-muted-foreground" aria-live="polite">
        {state.value.length === 0 ? LISTS.find((other) => other.list === list)!.empty : "No leagues here match."}
      </p>
    );
  }
  return (
    <ul className="divide-y" aria-label="Leagues">
      {shown.map((league) => (
        <li key={league.leagueId}>
          <button
            type="button"
            onClick={() => onOpen(league.address)}
            className="flex w-full items-center gap-2 px-2 py-3 text-left hover:bg-muted/50 focus-visible:bg-muted/50 sm:px-4"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-lg font-semibold wrap-break-word">{league.name}</span>{" "}
              <span className="block text-sm text-muted-foreground">{summaryText(league)}</span>{" "}
              <span className="block text-sm text-muted-foreground">Run by {league.creatorName}</span>
            </span>
            <ChevronRight aria-hidden className="h-5 w-5 shrink-0 text-muted-foreground" />
          </button>
        </li>
      ))}
    </ul>
  );
}
