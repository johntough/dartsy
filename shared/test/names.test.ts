import { describe, expect, it } from 'vitest';
import { PRINTABLE, normaliseKey } from '../src/names';

describe('normaliseKey', () => {
  it.each([
    ['The Rose & Crown', 'the-rose-and-crown'],
    ['the rose and crown ', 'the-rose-and-crown'],
    ['THE ROSE AND CROWN!', 'the-rose-and-crown'],
    ['  The   Crown\t', 'the-crown'],
    ["O'Neill's Bar", 'oneills-bar'],
    ['Rose&Crown', 'rose-and-crown'],
    ['Café 22', 'café-22'],
    ['Ｔｈｅ Ｃｒｏｗｎ', 'the-crown'],
    ['The Crown, Leeds', 'the-crown-leeds'],
    ['!!!', ''],
    ['', ''],
  ])('%j is %j', (name, key) => {
    expect(normaliseKey(name)).toBe(key);
  });
});

describe('PRINTABLE', () => {
  it.each([['The Crown', true], ['Café 22!', true], ['a\tb', false], ['a\nb', false], ['a\u200bb', false], ['\u0007', false], ['', false]])(
    '%j: %s',
    (name, printable) => {
      expect(PRINTABLE.test(name)).toBe(printable);
    },
  );
});
