import { z } from "zod";

/*
 * Zod, set up for the CSP (src/proxy.ts), which doesn't allow eval. Without jitless, Zod's first parse tries
 * Function("") to see if it can compile faster parsers: the browser blocks that and reports a CSP violation (Zod catches
 * the error and parses without it). Import z from here, not from "zod", so this runs before any schema is used.
 */
z.config({ jitless: true });

export { z };
