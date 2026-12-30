import type { Advancing, GroupCount } from './group-setup';

/*
 * Who meets whom in the first round after the groups (spec: group-tournaments, D22). Fixed, so there's no second draw:
 * nobody meets anyone from their own group in it, and with two going through, two from one group can only meet in the
 * final.
 */

/** Each line of the knockout, top to bottom, two to a match: "A1" is the winner of Group 1, "C2" second in Group 3. */
const LINES: Readonly<Record<`${GroupCount}x${Advancing}`, string>> = {
  // Never offered (group-setup.ts): the knockout would have 2 or 32 players.
  '2x1': '',
  '8x4': '',
  '2x2': 'A1 B2 B1 A2',
  '2x4': 'A1 B4 B2 A3 B1 A4 A2 B3',
  '4x1': 'A1 C1 B1 D1',
  '4x2': 'A1 C2 B1 D2 C1 A2 D1 B2',
  '4x4': 'A1 C4 B2 D3 D1 B4 C2 A3 C1 A4 D2 B3 B1 D4 A2 C3',
  '8x1': 'A1 E1 B1 F1 C1 G1 D1 H1',
  '8x2': 'A1 E2 B1 F2 C1 G2 D1 H2 E1 A2 F1 B2 G1 C2 H1 D2',
};

/** The place in the groups each line of the knockout goes to, both from 0. */
export function knockoutPlaces(groupCount: GroupCount, advancing: Advancing): { group: number; place: number }[] {
  return LINES[`${groupCount}x${advancing}`]
    .split(' ')
    .map((line) => ({ group: 'ABCDEFGH'.indexOf(line[0]!), place: Number(line[1]) - 1 }));
}
