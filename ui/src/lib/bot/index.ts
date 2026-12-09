import { BOT_LEVELS, botLevel } from "./levels";

export { throwVisit, type BotVisit, type Dart, type Skill } from "./bot";
export { BOT_LEVELS, botLevel, skillFor, type BotLevel } from "./levels";

/*
 * A bot match is an ordinary local match whose second player has the subject "bot:<level>" (spec: play-against-bot,
 * D3). The server stores the subject as given, so the level survives a restore from the server.
 */
const PREFIX = "bot:";

export const botSubject = (level: number) => `${PREFIX}${level}`;

export const botName = (level: number) => `Bot (Level ${level})`;

/** The bot level a player's subject names, or undefined if it isn't a bot. */
export function botLevelOf(subject: string | null | undefined): number | undefined {
  if (!subject?.startsWith(PREFIX)) return undefined;
  const level = Number(subject.slice(PREFIX.length));
  return BOT_LEVELS.some((l) => l.level === level) ? botLevel(level).level : undefined;
}
