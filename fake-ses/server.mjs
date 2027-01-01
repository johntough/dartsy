/*
 * A stand-in for Amazon SES, for the full-stack browser tests (docker-compose.e2e.yaml, ui/e2e-stack). Never deployed. Plain
 * Node, no dependencies. It keeps the emails it's given, for the tests to read, and sends nothing.
 *
 *   POST /v2/email/outbound-emails   SES's SendEmail
 *   GET  /e2e/emails?to=<address>    the emails to that address, oldest first: [{ from, subject, text, html }]
 *   GET  /health
 */
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

const emails = [];

const server = createServer(async (req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const { pathname, searchParams } = new URL(req.url ?? '/', 'http://localhost');
  const route = `${req.method} ${pathname}`;
  if (route === 'GET /health') return send(200, { ok: true });
  if (route === 'GET /e2e/emails') return send(200, emails.filter(({ to }) => to === searchParams.get('to')));
  if (route === 'POST /v2/email/outbound-emails') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const { FromEmailAddress, Destination, Content } = JSON.parse(body);
    const { Subject, Body } = Content.Simple;
    emails.push({ to: Destination.ToAddresses[0], from: FromEmailAddress, subject: Subject.Data, text: Body.Text.Data, html: Body.Html.Data });
    return send(200, { MessageId: randomUUID() });
  }
  return send(404, { error: `No route for ${route}` });
});

const port = Number(process.env.PORT || '9001');
server.listen(port, () => console.log(`fake SES on :${port}`));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
