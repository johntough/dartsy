// The live namespace's subscribe handler (spec: tournament-live-viewing, D11), run by AppSync in its APPSYNC_JS runtime:
// no regular expressions, no throw, no while, for(;;), ++ or in, and util is a global. A channel is only ever one match,
// /live/<tournamentId>/<matchIndex>: anything else, a wildcard above all (/live/*, which would receive, and cost, every
// match's events), is refused. Nothing checks publishes: only tournament-service may publish, by IAM (D2).

const HEX = '0123456789abcdef';
const DIGITS = '0123456789';
/** The lengths of a UUID's groups, as tournament IDs are. */
const UUID_GROUPS = [8, 4, 4, 4, 12];

function isOnly(text, allowed) {
  return text.split('').every((char) => allowed.indexOf(char) >= 0);
}

function isUuid(text) {
  const groups = text.toLowerCase().split('-');
  return groups.length === 5 && groups.every((group, index) => group.length === UUID_GROUPS[index] && isOnly(group, HEX));
}

/** 0, or a number without a leading 0: the form tournament-service publishes to. Never more than 4 digits. */
function isMatchIndex(text) {
  return text.length >= 1 && text.length <= 4 && isOnly(text, DIGITS) && (text === '0' || text.charAt(0) !== '0');
}

export function onSubscribe(ctx) {
  const segments = ctx.info.channel.segments;
  const isOneMatch = segments.length === 3 && segments[0] === 'live' && isUuid(segments[1]) && isMatchIndex(segments[2]);
  if (!isOneMatch) {
    util.unauthorized();
  }
}
