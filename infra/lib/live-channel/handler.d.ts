/** The live namespace's subscribe handler (handler.js), as AppSync calls it. */
export function onSubscribe(ctx: { info: { channel: { path: string; segments: string[] } } }): void;
