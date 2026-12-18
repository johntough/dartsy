import type { APIGatewayProxyEventV2WithJWTAuthorizer, Context } from 'aws-lambda';
import type { z } from 'zod';
import { type Caller, callerOf } from './caller';
import { type HttpResponse, HttpError, badRequest, errorResponse, notFound } from './http';
import { type RouteMatch, routeMatcher } from './routes';

/*
 * What every Lambda behind the HTTP API (payload format 2.0, a JWT authorizer on each route) does with a request: find
 * the caller, match the route, run its function, turn errors into responses and log one line. Each service passes its
 * own table of routes.
 *
 * Every request needs a caller (see caller.ts), checked before routing, as the authorizer does in AWS. CORS preflights
 * and unknown paths are answered by the HTTP API itself and never reach the function.
 *
 * The exception is a device route, for devices that aren't signed in. It has no authorizer, so its function is given no
 * caller, whatever token was sent, and must check the request's own credential before anything else.
 */

export type ApiEvent = APIGatewayProxyEventV2WithJWTAuthorizer;

export interface ApiRequest {
  event: ApiEvent;
  caller: Caller;
  /** The route's path parameters by name, URL-decoded. */
  params: Record<string, string>;
}

export type RouteHandler<S> = (request: ApiRequest, services: S) => Promise<HttpResponse>;

/** For a route without the authorizer: there's no caller to use by mistake. */
export type DeviceRouteHandler<S> = (request: Omit<ApiRequest, 'caller'>, services: S) => Promise<HttpResponse>;

/** The parts of the service's Powertools Logger used here. The service makes it, so its lines carry its name. */
export interface RequestLogger {
  addContext(context: Context): void;
  appendKeys(keys: Record<string, unknown>): void;
  removeKeys(keys: string[]): void;
  info(message: string, extra: Record<string, unknown>): void;
  warn(message: string, extra: Record<string, unknown>): void;
  error(message: string, extra: Record<string, unknown>): void;
}

/**
 * The Lambda handler for a table of routes. The route is matched from the method and rawPath (not the event's
 * routeKey), so the handler behaves the same whichever routes are in front of it. Anything that matches no route is a
 * 404.
 */
export function createApiHandler<K extends string, S, D extends string = never>(
  routes: Record<K, RouteHandler<S>>,
  services: S,
  logger: RequestLogger,
  deviceRoutes: Record<D, DeviceRouteHandler<S>> = {} as Record<D, DeviceRouteHandler<S>>,
): (event: ApiEvent, context?: Context) => Promise<HttpResponse> {
  const matchRoute = routeMatcher(Object.keys(routes) as K[]);
  const matchDeviceRoute = routeMatcher(Object.keys(deviceRoutes) as D[]);

  return async (event, context) => {
    if (context !== undefined) {
      logger.addContext(context);
    }
    const method = event.requestContext.http.method;
    const path = event.rawPath;
    const started = Date.now();
    // Keys on every line of this request, removed after it so the next invocation starts clean.
    const keys = ['subject', 'route'];

    let response: HttpResponse;
    try {
      const paramsOf = (route: RouteMatch) => {
        logger.appendKeys({ route: route.routeKey });
        const params = Object.fromEntries(
          Object.entries(route.params).map(([name, value]) => [name, decodePathSegment(value)]),
        );
        logger.appendKeys(params);
        keys.push(...Object.keys(params));
        return params;
      };

      const deviceRoute = matchDeviceRoute(method, path);
      if (deviceRoute !== undefined) {
        response = await deviceRoutes[deviceRoute.routeKey]({ event, params: paramsOf(deviceRoute) }, services);
      } else {
        const caller = callerOf(event);
        logger.appendKeys({ subject: caller.subject });
        const route = matchRoute(method, path);
        if (route === undefined) {
          throw notFound(`No route for ${method} ${path}`);
        }
        response = await routes[route.routeKey]({ event, caller, params: paramsOf(route) }, services);
      }
    } catch (error) {
      response = toErrorResponse(error, method, path, logger);
    }
    // One line per request, for the dashboards: requests, errors and latency by route.
    logger.info('Request handled', {
      event: 'request',
      method,
      statusCode: response.statusCode,
      durationMs: Date.now() - started,
    });
    logger.removeKeys(keys);
    return response;
  };
}

/** Status codes as before (D10). The body names only the status: the detail is logged, not returned. */
function toErrorResponse(error: unknown, method: string, path: string, logger: RequestLogger): HttpResponse {
  if (error instanceof HttpError) {
    logger.warn(`${method} ${path}: ${error.statusCode} ${error.message}`, { statusCode: error.statusCode });
    return errorResponse(error.statusCode, REASONS[error.statusCode]);
  }
  logger.error(`${method} ${path} failed`, { error });
  return errorResponse(500, 'Internal Server Error');
}

const REASONS = { 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 409: 'Conflict' } as const;

/** The JSON body, validated: a missing, malformed or invalid body is a 400. */
export function parseBody<T extends z.ZodType>(event: ApiEvent, schema: T): z.infer<T> {
  if (event.body === undefined || event.body === null || event.body === '') {
    throw badRequest('Required request body is missing');
  }
  const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (error) {
    throw badRequest('Request body is not JSON', { cause: error });
  }

  const result = schema.safeParse(value);
  if (!result.success) {
    throw badRequest(`Invalid request body: ${result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  }
  return result.data;
}

function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch (error) {
    throw badRequest(`Malformed path segment: ${segment}`, { cause: error });
  }
}
