import { type ApiEventFactory, apiEvents } from '@dartsy/shared/testing/events';
import { DEVICE_ROUTE_KEYS, PUBLIC_ROUTE_KEYS, ROUTE_KEYS } from '../src/routes';

export type { EventOptions } from '@dartsy/shared/testing/events';

/** Payload format 2.0 events for tournament-service's routes, as the HTTP API sends them (shared/testing/events.ts). */
export const apiEvent: ApiEventFactory = apiEvents([...ROUTE_KEYS, ...DEVICE_ROUTE_KEYS, ...PUBLIC_ROUTE_KEYS]);
