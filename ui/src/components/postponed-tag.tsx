/** In place of a match's score, or beside it: it won't be played on its date, and has no other yet (spec: leagues, D49). */
export default function PostponedTag() {
  return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200">Postponed</span>;
}
