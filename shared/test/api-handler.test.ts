import type { Context } from 'aws-lambda';
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { type RequestLogger, createApiHandler, parseBody } from '../src/api-handler';
import { type HttpResponse, badRequest, conflict, empty, forbidden, json, text } from '../src/http';
import { type EventOptions, apiEvents } from '../testing/events';

/** The request wrapper both services' handlers are made with. Their own tests cover their routes through it. */

const BodySchema = z.object({ name: z.string() });

interface Services {
  greeting: string;
}

/** Records every line with the keys it would carry, as Powertools' logger adds them. */
class FakeLogger implements RequestLogger {
  readonly lines: Record<string, unknown>[] = [];
  contexts = 0;
  keys: Record<string, unknown> = {};

  addContext() {
    this.contexts++;
  }
  appendKeys(keys: Record<string, unknown>) {
    this.keys = { ...this.keys, ...keys };
  }
  removeKeys(keys: string[]) {
    this.keys = Object.fromEntries(Object.entries(this.keys).filter(([name]) => !keys.includes(name)));
  }
  info = (message: string, extra: Record<string, unknown>) => this.add('INFO', message, extra);
  warn = (message: string, extra: Record<string, unknown>) => this.add('WARN', message, extra);
  error = (message: string, extra: Record<string, unknown>) => this.add('ERROR', message, extra);

  private add(level: string, message: string, extra: Record<string, unknown>) {
    this.lines.push({ level, message, ...this.keys, ...extra });
  }
}

const ROUTES = {
  'GET /hello/{name}': async ({ caller, params }: { caller: { subject: string }; params: Record<string, string> }, services: Services) =>
    json(200, { text: `${services.greeting} ${params.name}`, caller: caller.subject }),
  'POST /names': async ({ event }: { event: Parameters<typeof parseBody>[0] }) => text(201, parseBody(event, BodySchema).name),
  'DELETE /names': async () => empty(204),
  'GET /bad': async () => {
    throw badRequest('detail');
  },
  'GET /forbidden': async () => {
    throw forbidden('detail');
  },
  'GET /conflict': async () => {
    throw conflict('detail');
  },
  'GET /broken': async () => {
    throw new Error('dynamodb unavailable at 10.0.0.1');
  },
};

const DEVICE_ROUTES = {
  'GET /device/{id}': async (request: { event: Parameters<typeof parseBody>[0]; params: Record<string, string> }) =>
    json(200, { id: request.params.id, sent: request.event.headers.authorization, hasCaller: 'caller' in request }),
};

const apiEvent = apiEvents([...Object.keys(ROUTES), ...Object.keys(DEVICE_ROUTES)]);
let logger: FakeLogger;
let handler: ReturnType<typeof createApiHandler>;

beforeEach(() => {
  logger = new FakeLogger();
  handler = createApiHandler(ROUTES, { greeting: 'Hello' }, logger, DEVICE_ROUTES);
});

const call = (method: string, path: string, options?: EventOptions): Promise<HttpResponse> =>
  handler(apiEvent(method, path, options));

describe('createApiHandler', () => {
  it("runs the route's function with the caller, the decoded path parameters and the services", async () => {
    const response = await call('GET', '/hello/a%20b');

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body!)).toEqual({ text: 'Hello a b', caller: 'alice' });
  });

  it('passes on a response with no body', async () => {
    expect(await call('DELETE', '/names')).toEqual({ statusCode: 204 });
  });

  it('checks the caller before the route', async () => {
    expect((await call('GET', '/nowhere', { subject: null })).statusCode).toBe(401);
    expect((await call('GET', '/nowhere')).statusCode).toBe(404);
    expect((await call('DELETE', '/hello/bob')).statusCode).toBe(404);
  });

  it("runs a device route without a caller, and gives it none even when a signed-in user's token is sent", async () => {
    const device = await call('GET', '/device/b%201', { subject: null, token: null, authorization: 'Board secret' });
    expect(JSON.parse(device.body!)).toEqual({ id: 'b 1', sent: 'Board secret', hasCaller: false });
    expect(JSON.parse((await call('GET', '/device/1')).body!)).toMatchObject({ hasCaller: false });

    expect(logger.lines[0]).toMatchObject({ event: 'request', route: 'GET /device/{id}', id: 'b 1', statusCode: 200 });
    expect(logger.lines[0]).not.toHaveProperty('subject');
    expect(JSON.stringify(logger.lines)).not.toContain('secret');
    expect(logger.keys).toEqual({});
  });

  it("never takes a device's credential on a user's route", async () => {
    const options = { subject: null, token: null, authorization: 'Board secret' };
    expect((await call('GET', '/hello/bob', options)).statusCode).toBe(401);
  });

  it.each([
    ['/bad', 400, 'Bad Request'],
    ['/hello/%E0%A4%A', 400, 'Bad Request'],
    ['/forbidden', 403, 'Forbidden'],
    ['/conflict', 409, 'Conflict'],
    ['/broken', 500, 'Internal Server Error'],
  ])('answers GET %s with %i, naming only the status', async (path, statusCode, message) => {
    const response = await call('GET', path);

    expect(response.statusCode).toBe(statusCode);
    expect(JSON.parse(response.body!)).toEqual({ message });
  });

  it('logs one summary line per request, with the keys the dashboards query, and keeps none for the next', async () => {
    await handler(apiEvent('GET', '/hello/bob'), { awsRequestId: 'request-1' } as Context);

    expect(logger.contexts).toBe(1);
    expect(logger.lines).toEqual([
      {
        level: 'INFO',
        message: 'Request handled',
        subject: 'alice',
        route: 'GET /hello/{name}',
        name: 'bob',
        event: 'request',
        method: 'GET',
        statusCode: 200,
        durationMs: expect.any(Number),
      },
    ]);
    expect(logger.keys).toEqual({});
  });

  it('logs the detail of a rejected request as a warning, and of a failure as an error', async () => {
    await call('GET', '/bad');
    await call('GET', '/broken');

    expect(logger.lines.map((line) => [line.level, line.statusCode])).toEqual([
      ['WARN', 400],
      ['INFO', 400],
      ['ERROR', undefined],
      ['INFO', 500],
    ]);
    expect(logger.lines[0]!.message).toContain('detail');
    expect(logger.lines[2]!.error).toBeInstanceOf(Error);
  });
});

describe('parseBody', () => {
  it('reads a JSON body, base64-encoded or not', async () => {
    expect((await call('POST', '/names', { body: { name: 'Ann' } })).body).toBe('Ann');
    expect((await call('POST', '/names', { body: { name: 'Ann' }, base64: true })).body).toBe('Ann');
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['malformed', '{"name":'],
    ['invalid', { name: 1 }],
  ])('is a 400 for a %s body', async (_, body) => {
    expect((await call('POST', '/names', { body })).statusCode).toBe(400);
  });
});
