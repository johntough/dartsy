import { type DeviceRouteHandler, type RouteHandler, createApiHandler } from '@dartsy/shared/api-handler';
import { logger } from './config';
import type { PublicRouteKey, RouteKey } from './routes';

/*
 * Lambda entry point for leagues, behind the same API Gateway HTTP API as match-engine (payload format 2.0), with one
 * route per endpoint (routes.ts). The tables below are every route this service answers: the first has a JWT authorizer
 * on each, and the second is for people who aren't signed in. shared's createApiHandler does the rest (caller, route
 * matching, errors, the request log line).
 */

/** What the routes need. Nothing yet: tests will pass services built on fakes, and Lambda the real ones. */
export type Services = Record<string, never>;

/** One function per route key: the Record type makes TypeScript require exactly the keys in routes.ts. */
const routes: Record<RouteKey, RouteHandler<Services>> = {};

/** Without an authorizer, so each may only return what anyone can see (spec: leagues, D38). */
const publicRoutes: Record<PublicRouteKey, DeviceRouteHandler<Services>> = {};

/** Creates a handler over the given services. */
export function createHandler(services: Services) {
  return createApiHandler(routes, services, logger, publicRoutes);
}

export const handler = createHandler({});
