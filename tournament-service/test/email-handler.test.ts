import { type IncomingMessage, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { SQSEvent } from 'aws-lambda';
import { afterAll, expect, it, vi } from 'vitest';

/* The email function as it's deployed, its settings and AWS clients included, against stand-ins for DynamoDB and SES. */

const requests: { path: string; body: Record<string, any> }[] = [];
const server = createServer(async (request: IncomingMessage, response) => {
  let body = '';
  for await (const chunk of request) body += chunk;
  requests.push({ path: request.url!, body: JSON.parse(body) });
  response.setHeader('content-type', 'application/json');
  response.end(JSON.stringify(request.url === '/' ? { Item: { email: { S: 'ann@example.test' } } } : { MessageId: 'm1' }));
});

afterAll(() => {
  vi.unstubAllEnvs();
  server.close();
});

it('looks up the player, then sends the email from the address it is given', async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const env = {
    AWS_ENDPOINT_URL_DYNAMODB: endpoint, AWS_ENDPOINT_URL_SESV2: endpoint, AWS_ACCESS_KEY_ID: 'x', AWS_SECRET_ACCESS_KEY: 'x',
    DYNAMODB_USERS_TABLE: 'dartsy-users', EMAIL_FROM: 'from@dartsy.test', EMAIL_REPLY_TO: 'reply@dartsy.test', APP_URL: 'https://www.dartsy.test',
  };
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  const { handler } = await import('../src/email-handler');
  const message = { kind: 'registered', subject: 's-ann', name: 'Ann', tournamentId: 't1', tournamentName: 'Cup', venueName: 'The Crown', startsAt: '2027-07-09T18:30:00.000Z' };

  await handler({ Records: [{ body: JSON.stringify(message) }] } as SQSEvent);

  const [lookUp, email] = requests;
  expect(lookUp!.body).toMatchObject({ TableName: 'dartsy-users', Key: { idpSubject: { S: 's-ann' } } });
  expect(email).toMatchObject({
    path: '/v2/email/outbound-emails',
    body: { FromEmailAddress: 'from@dartsy.test', ReplyToAddresses: ['reply@dartsy.test'], Destination: { ToAddresses: ['ann@example.test'] } },
  });
  expect(email!.body.Content.Simple.Body.Text.Data).toContain('https://www.dartsy.test/tournament?id=t1');
});
