import { readFileSync } from 'node:fs';

/** Raw JSON text of a file in testing/fixtures. */
export function fixtureText(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
}

/** A fixture as plain JSON, to change before sending or parsing. */
export function fixtureJson(name: string): Record<string, any> {
  return JSON.parse(fixtureText(name));
}
