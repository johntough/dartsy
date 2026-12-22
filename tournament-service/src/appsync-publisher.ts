import { createHash, createHmac, type Hash, type Hmac } from 'node:crypto';
import { SignatureV4 } from '@smithy/signature-v4';
import type { AwsCredentialIdentityProvider, Checksum, SourceData } from '@smithy/types';
import { type LiveEvent, type LivePublisher, NO_LIVE_PUBLISHER } from './board-live';

/** How long a publish may take before it's given up: the device is waiting on the request (D9). */
export const PUBLISH_TIMEOUT_MS = 1000;

/** SHA-256 for the signer, and HMAC-SHA-256 when it's given a secret: Node's own, so no package for it. */
export class NodeSha256 implements Checksum {
  private hash: Hash | Hmac;

  constructor(private readonly secret?: SourceData) {
    this.hash = this.start();
  }

  update(data: Uint8Array): void {
    this.hash.update(data);
  }

  async digest(): Promise<Uint8Array> {
    return new Uint8Array(this.hash.digest());
  }

  reset(): void {
    this.hash = this.start();
  }

  private start(): Hash | Hmac {
    if (this.secret === undefined) return createHash('sha256');
    // Node takes a string or a typed array as a key, but not a bare ArrayBuffer. The signer gives a string, then each
    // step's Uint8Array.
    return createHmac('sha256', this.secret instanceof ArrayBuffer ? new Uint8Array(this.secret) : (this.secret as string | Uint8Array));
  }
}

/**
 * Where live-viewing tournaments publish: the Event API if there's one (DartsyTournamentService sets its host), or
 * nowhere, locally and in the e2e stack (D14).
 */
export function livePublisherOf(
  { liveEventsHttpDns, region }: { liveEventsHttpDns: string | null; region: string },
  credentials: AwsCredentialIdentityProvider,
): LivePublisher {
  return liveEventsHttpDns === null ? NO_LIVE_PUBLISHER : new AppSyncLivePublisher({ httpDns: liveEventsHttpDns, region, credentials });
}

export interface AppSyncPublisherOptions {
  /** The Event API's HTTP host, as its stack outputs it: `<id>.appsync-api.<region>.amazonaws.com`. */
  httpDns: string;
  region: string;
  credentials: AwsCredentialIdentityProvider;
  fetch?: typeof fetch;
}

/**
 * Publishes to the Event API's channel for a match, `/live/<tournamentId>/<matchIndex>` (spec: tournament-live-viewing,
 * D1, D9): one signed POST, as only IAM may publish (D2). A failure, a timeout included, is thrown for `announce` to log.
 */
export class AppSyncLivePublisher implements LivePublisher {
  private readonly signer: SignatureV4;
  private readonly fetch: typeof fetch;

  constructor(private readonly options: AppSyncPublisherOptions) {
    this.signer = new SignatureV4({ service: 'appsync', region: options.region, credentials: options.credentials, sha256: NodeSha256 });
    this.fetch = options.fetch ?? fetch;
  }

  async publish(tournamentId: string, matchIndex: number, event: LiveEvent): Promise<void> {
    const { httpDns } = this.options;
    // Each event is a string of JSON: the API passes it on as it is.
    const body = JSON.stringify({ channel: `/live/${tournamentId}/${matchIndex}`, events: [JSON.stringify(event)] });
    const signed = await this.signer.sign({
      method: 'POST',
      protocol: 'https:',
      hostname: httpDns,
      path: '/event',
      headers: { host: httpDns, 'content-type': 'application/json' },
      body,
    });
    const response = await this.fetch(`https://${httpDns}/event`, {
      method: 'POST',
      headers: signed.headers,
      body,
      signal: AbortSignal.timeout(PUBLISH_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`The Event API answered ${response.status}: ${await response.text()}`);
    // A 200 can still hold events it refused.
    const { failed } = (await response.json()) as { failed?: unknown[] };
    if (failed !== undefined && failed.length > 0) throw new Error(`The Event API refused the event: ${JSON.stringify(failed)}`);
  }
}
