"use client";

import { type ReactNode, useState } from "react";
import { CalendarDays, CalendarPlus, Flag, Layers, type LucideIcon, Pencil, RotateCcw, Settings, ShieldCheck, Trash2, Trophy, Undo2, UserMinus, UserPlus, Users } from "lucide-react";
import { useApp } from "@/components/app-provider";
import LeagueDetailsDialog from "@/components/league-details-dialog";
import {
  BackToDraftDialog,
  DeleteDraftDialog,
  DeleteLeagueDialog,
  EditSeasonDialog,
  FinishSeasonDialog,
  NameDivisionsDialog,
  PutBackDialog,
  RemoveTeamDialog,
  RenameTeamDialog,
  ReopenSeasonDialog,
} from "@/components/league-manage-dialogs";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useLeagueChange } from "@/hooks/use-league";
import { useToast } from "@/hooks/use-toast";
import { administratorsPath, fixturesPath, type League, newSeasonPath, type PlayedDivision, type Removal, type Season, type SeasonStatus, type Team } from "@/lib/league";
import { manageActions } from "@/lib/league-home";
import { deleteLeague, deleteSeason, editLeague, editSeason, removeTeam, renameTeam, setSeasonStatus } from "@/lib/league-requests";

interface LeagueManageProps {
  league: League;
  /** The one showing: null when there's none yet. */
  season: Season | null;
  /** And its division, once it's loaded. */
  division: PlayedDivision | null;
  /** Whether Finish season is being asked about: the page suggests it too. */
  isFinishing: boolean;
  onFinishing: (isFinishing: boolean) => void;
  onAddPlayOff: () => void;
  onLeague: (league: League) => void;
  onDivision: (division: PlayedDivision) => void;
  onReload: () => Promise<unknown>;
}

type Dialog = "season" | "divisions" | "teams" | "remove" | "putBack" | "reopen" | "draft" | "deleteDraft" | "details" | "deleteLeague";

/**
 * What a league's administrators can do besides entering results (spec: leagues, D46), in a menu so that the page stays
 * simple. Only what's possible for the season showing is offered; league-service refuses anyone else.
 */
export default function LeagueManage({ league, season, division, isFinishing, onFinishing, onAddPlayOff, onLeague, onDivision, onReload }: LeagueManageProps) {
  const { open, swap } = useApp();
  const { toast } = useToast();
  const { isSaving, run } = useLeagueChange(onReload);
  const [isOpen, setIsOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const can = manageActions(league, season);
  const { leagueId } = league;
  const { version } = league.manage!;

  /** Closes the menu first. */
  const choose = (action: () => void) => () => {
    setIsOpen(false);
    action();
  };
  const ask = (which: Dialog) => choose(() => setDialog(which));
  const close = () => {
    setDialog(null);
    onFinishing(false);
  };

  /** Makes a change to the league, and closes what asked for it unless it has to be tried again. */
  const change = async (what: string, send: () => Promise<League>, done: string) => {
    const outcome = await run(what, async () => {
      onLeague(await send());
      toast({ title: done });
    });
    if (outcome !== "failed") close();
  };
  const setStatus = (status: SeasonStatus, what: string, done: string) => () =>
    change(what, () => setSeasonStatus(leagueId, season!.seasonId, status, version), done);

  const setRemoval = async ({ teamId, name }: Team, removal: Removal | null) => {
    const outcome = await run(removal === null ? "Put the Team Back" : "Remove the Team", async () => {
      onDivision(await removeTeam(leagueId, division!, teamId, removal));
      toast({ title: `${name} ${removal === null ? "Is Back" : "Has Been Removed"}` });
    });
    if (outcome !== "failed") close();
  };

  const shared = { isBusy: isSaving, onClose: close };
  return (
    <>
      <Sheet open={isOpen} onOpenChange={setIsOpen}>
        <SheetTrigger asChild>
          <Button variant="outline" className="h-12 shrink-0 px-4 text-base">
            <Settings aria-hidden />
            Manage
          </Button>
        </SheetTrigger>
        <SheetContent side="right" className="flex w-80 flex-col gap-1 overflow-y-auto p-4 pt-12 sm:max-w-xs">
          <SheetTitle className="sr-only">Manage {league.name}</SheetTitle>
          <SheetDescription className="sr-only">What the league&apos;s administrators can do</SheetDescription>
          {season !== null && (
            <Group title={season.name}>
              {can.editFixtures && (
                <Item icon={CalendarDays} onClick={choose(() => open(fixturesPath(leagueId, season.seasonId)))}>
                  {season.status === "draft" ? "Edit fixtures" : "Dates and free weeks"}
                </Item>
              )}
              {can.renameTeams && division !== null && (
                <Item icon={Users} onClick={ask("teams")}>
                  Rename a team
                </Item>
              )}
              {can.removeTeam && division !== null && (
                <Item icon={UserMinus} onClick={ask("remove")}>
                  Remove a team
                </Item>
              )}
              {can.removeTeam && division?.teams.some(({ removal }) => removal !== undefined) && (
                <Item icon={UserPlus} onClick={ask("putBack")}>
                  Put a team back
                </Item>
              )}
              <Item icon={Pencil} onClick={ask("season")}>
                {season.status === "draft" ? "Name and start date" : "Rename season"}
              </Item>
              {season.divisionCount > 1 && (
                <Item icon={Layers} onClick={ask("divisions")}>
                  Division names
                </Item>
              )}
              {can.finish && (
                <Item icon={Flag} onClick={choose(() => onFinishing(true))}>
                  Finish season
                </Item>
              )}
              {can.addPlayOff && division !== null && (
                <Item icon={Trophy} onClick={choose(onAddPlayOff)}>
                  Add a play-off
                </Item>
              )}
              {can.reopen && (
                <Item icon={RotateCcw} onClick={ask("reopen")}>
                  Reopen season
                </Item>
              )}
              {can.backToDraft && division?.results.length === 0 && (
                <Item icon={Undo2} onClick={ask("draft")}>
                  Back to draft
                </Item>
              )}
              {can.deleteDraft && (
                <Item icon={Trash2} isDangerous onClick={ask("deleteDraft")}>
                  Delete draft
                </Item>
              )}
            </Group>
          )}
          <Group title="League">
            {can.createSeason && (
              <Item icon={CalendarPlus} onClick={choose(() => open(newSeasonPath(leagueId)))}>
                Create a season
              </Item>
            )}
            <Item icon={Settings} onClick={ask("details")}>
              League details
            </Item>
            <Item icon={ShieldCheck} onClick={choose(() => open(administratorsPath(league.address)))}>
              Administrators
            </Item>
            {can.deleteLeague && (
              <Item icon={Trash2} isDangerous onClick={ask("deleteLeague")}>
                Delete league
              </Item>
            )}
          </Group>
        </SheetContent>
      </Sheet>

      {season !== null && (
        <>
          {isFinishing && can.finish && (
            <FinishSeasonDialog {...shared} leagueId={leagueId} season={season} onAct={setStatus("complete", "Finish the Season", `${season.name} Has Finished`)} />
          )}
          {dialog === "draft" && can.backToDraft && (
            <BackToDraftDialog {...shared} leagueId={leagueId} season={season} onAct={setStatus("draft", "Change the Season", `${season.name} Is a Draft Again`)} />
          )}
          {dialog === "reopen" && can.reopen && (
            <ReopenSeasonDialog {...shared} season={season} onAct={setStatus("live", "Reopen the Season", `${season.name} Is Live Again`)} />
          )}
          {dialog === "deleteDraft" && can.deleteDraft && (
            <DeleteDraftDialog {...shared} season={season} onAct={() => change("Delete the Draft", () => deleteSeason(leagueId, season.seasonId), "Draft Deleted")} />
          )}
          {dialog === "season" && (
            <EditSeasonDialog
              {...shared}
              season={season}
              others={league.seasons.filter((other) => other !== season).map((other) => other.name)}
              onSave={(edit) => change("Save the Season", () => editSeason(leagueId, season.seasonId, edit, version), "Season Saved")}
            />
          )}
          {dialog === "divisions" && (
            <NameDivisionsDialog
              {...shared}
              season={season}
              onSave={(divisionNames) =>
                change(
                  "Save the Names",
                  () => editSeason(leagueId, season.seasonId, { name: season.name, startDate: season.startDate, divisionNames }, version),
                  "Division Names Saved",
                )
              }
            />
          )}
          {dialog === "remove" && division !== null && can.removeTeam && (
            <RemoveTeamDialog {...shared} divisionNames={season.divisionNames} division={division} onSave={setRemoval} />
          )}
          {dialog === "putBack" && division?.teams.some(({ removal }) => removal !== undefined) && can.removeTeam && (
            <PutBackDialog {...shared} division={division} onSave={(team) => setRemoval(team, null)} />
          )}
          {dialog === "teams" && division !== null && can.renameTeams && (
            <RenameTeamDialog
              {...shared}
              divisionNames={season.divisionNames}
              division={division}
              onSave={async (teamId, name) => {
                const outcome = await run("Rename the Team", async () => {
                  onDivision(await renameTeam(leagueId, division, teamId, name));
                  // The league's version has changed too.
                  await onReload();
                });
                if (outcome === "saved") close();
              }}
            />
          )}
        </>
      )}
      {dialog === "details" && (
        <LeagueDetailsDialog
          {...shared}
          league={league}
          onSave={(edit) => change("Save the League", () => editLeague(leagueId, { ...edit, expectedVersion: version }), "League Saved")}
        />
      )}
      {dialog === "deleteLeague" && (
        <DeleteLeagueDialog
          {...shared}
          name={league.name}
          onAct={async () => {
            const outcome = await run("Delete the League", () => deleteLeague(leagueId));
            if (outcome === "saved") {
              toast({ title: `${league.name} Has Been Deleted` });
              swap("/leagues?list=mine");
            }
          }}
        />
      )}
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="border-b pb-2 last:border-0">
      <h2 className="px-3 py-2 text-sm font-semibold text-muted-foreground wrap-break-word">{title}</h2>
      {children}
    </section>
  );
}

function Item({ icon: Icon, isDangerous = false, onClick, children }: { icon: LucideIcon; isDangerous?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button
      variant="ghost"
      className={`h-12 w-full justify-start gap-3 px-3 text-base [&_svg]:size-5 ${isDangerous ? "text-red-700 dark:text-red-300" : ""}`}
      onClick={onClick}
    >
      <Icon aria-hidden />
      {children}
    </Button>
  );
}
