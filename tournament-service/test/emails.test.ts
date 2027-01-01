import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { SESv2Client } from '@aws-sdk/client-sesv2';
import type { SQSClient, SendMessageBatchCommand } from '@aws-sdk/client-sqs';
import type { SQSEvent } from 'aws-lambda';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { logger } from '../src/config';
import { SqsRegistrationNotifier, notifierOf } from '../src/email-publisher';
import { DynamoDbEmailRecipients } from '../src/email-recipients';
import { type Mailer, createEmailHandler } from '../src/email-sender';
import { type EmailText, emailText } from '../src/email-text';
import { NO_NOTIFIER, type RegistrationEmail } from '../src/registration-emails';
import { SesMailer } from '../src/ses-mailer';
import { undrawnTournament } from './fakes';

const EMAIL: RegistrationEmail = {
  kind: 'registered', subject: 's-ann', name: 'Ann Brown', tournamentId: 't1', tournamentName: 'Friday Knockout', venueName: 'The Crown', startsAt: '2027-07-09T18:30:00.000Z',
};
const APP = 'https://www.dartsy.test';
const ADDRESS = 'ann@example.test';

afterEach(() => vi.restoreAllMocks());

describe('what an email says', () => {
  it('has the venue, the start in UK time, and links to the tournament and the switch', () => {
    expect(emailText(EMAIL, APP)).toEqual({
      subject: "You're registered for Friday Knockout",
      text: [
        "You're registered for Friday Knockout as Ann Brown.",
        'Venue: The Crown\nStarts: Friday, 9 July 2027 at 19:30',
        "When you arrive, inform the tournament director, so they can confirm your entry before the draw. If you can't play, please withdraw on the tournament's page, so someone else can.",
        `View the tournament:\n${APP}/tournament?id=t1`,
        `--\nYou're getting this because you registered for this tournament. To stop these emails, turn off "Tournament emails" on your profile:\n${APP}/profile`,
      ].join('\n\n'),
      html: expect.stringMatching(/^<!DOCTYPE html>/),
    });
    expect(emailText({ ...EMAIL, startsAt: '2027-01-08T19:30:00.000Z' }, APP).text).toContain('Starts: Friday, 8 January 2027 at 19:30');
  });

  it.each<[Partial<RegistrationEmail>, string, string]>([
    [{ kind: 'reserve', position: 2 }, "You're on the reserve list for Friday Knockout", "Friday Knockout is full, so you're number 2 on its reserve list, as Ann Brown."],
    [{ kind: 'place' }, 'You have a place in Friday Knockout', "A place has come free, so you're now registered for Friday Knockout as Ann Brown."],
    [{ kind: 'removed' }, "You've been taken off the list for Friday Knockout", "The tournament director has taken you off the list for Friday Knockout. You were down as Ann Brown."],
  ])('for %j', (change, subject, opening) => {
    const email = emailText({ ...EMAIL, ...change }, APP);
    expect([email.subject, email.text.split('\n')[0]]).toEqual([subject, opening]);
  });
});

describe('how an email looks', () => {
  /** What a reader sees of it, a line for each element. */
  const shown = (html: string) =>
    html.replace(/^[^]*<body/, '<body').replace(/<[^>]+>/g, '\n').replace(/&#39;/g, "'").split('\n').map((line) => line.trim()).filter(Boolean);
  const links = (html: string) => [...html.matchAll(/(?:href|src)="([^"]*)"/g)].map(([, url]) => url);

  it('says the same as the text, under a heading, with links to the tournament and the switch', () => {
    const { html } = emailText({ ...EMAIL, kind: 'place' }, APP);
    expect(shown(html)).toEqual([
      'Dartsy',
      'You have a place',
      "A place has come free, so you're now registered for Friday Knockout as Ann Brown.",
      'Friday Knockout',
      'The Crown',
      'Friday, 9 July 2027 at 19:30',
      'When you arrive, inform the tournament director, so they can confirm your entry before the draw.',
      'View the Tournament',
      "You're getting this because you registered for this tournament.",
      'Turn off tournament emails',
    ]);
    expect(links(html)).toEqual([`${APP}/images/email-logo.png`, `${APP}/tournament?id=t1`, `${APP}/profile`]);
  });

  it.each<[RegistrationEmail['kind'], string]>([
    ['registered', "You're registered"],
    ['reserve', "You're on the reserve list"],
    ['removed', "You've been taken off the list"],
  ])('heads one for %s', (kind, heading) => {
    expect(shown(emailText({ ...EMAIL, kind, position: 1 }, APP).html)[1]).toBe(heading);
  });

  it("can't have HTML put in it by a name", () => {
    const bad = `<a href="https://elsewhere.test">Win & 'go'</a>`;
    const { html, text } = emailText({ ...EMAIL, name: bad, tournamentName: bad, venueName: bad }, APP);
    expect(links(html)).toEqual(links(emailText(EMAIL, APP).html));
    expect(html.split('&lt;a href=&quot;https://elsewhere.test&quot;&gt;Win &amp; &#39;go&#39;&lt;/a&gt;')).toHaveLength(5);
    expect(text).toContain(`Venue: ${bad}`);
  });
});

describe('queueing', () => {
  const reserves = (count: number, state: 'reserve' | 'registered') =>
    undrawnTournament({ registrations: Array.from({ length: count }, (_, i) => ({ registrationId: `r${i}`, subject: `s${i}`, name: `P${i}`, state })) });
  const queue = (answer: () => Promise<object> = async () => ({})) => {
    const sent: SendMessageBatchCommand['input'][] = [];
    const send = async ({ input }: SendMessageBatchCommand) => (sent.push(input), answer());
    return { sent, notifier: new SqsRegistrationNotifier({ send } as unknown as SQSClient, 'https://queue') };
  };

  it('sends each email in its player\'s group, ten at a time', async () => {
    const { sent, notifier } = queue();
    await notifier.changed(reserves(23, 'reserve'), reserves(23, 'registered'), 'alice');
    expect(sent.map(({ QueueUrl, Entries }) => [QueueUrl, Entries!.length])).toEqual([['https://queue', 10], ['https://queue', 10], ['https://queue', 3]]);
    const entries = sent.flatMap(({ Entries }) => Entries!);
    expect(entries.map(({ MessageGroupId }) => MessageGroupId)).toEqual(Array.from({ length: 23 }, (_, i) => `s${i}`));
    expect(sent[1]!.Entries!.map(({ Id }) => Id)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
    expect(JSON.parse(entries[22]!.MessageBody!)).toMatchObject({ kind: 'place', subject: 's22', name: 'P22' });
    expect(new Set(entries.map(({ MessageDeduplicationId }) => MessageDeduplicationId)).size).toBe(23);
  });

  it('sends nothing when nobody is affected', async () => {
    const { sent, notifier } = queue();
    await notifier.changed(reserves(3, 'reserve'), reserves(3, 'reserve'), 'alice');
    expect(sent).toEqual([]);
  });

  it.each<[string, () => Promise<object>, string]>([
    ['it fails', () => Promise.reject(new Error('SQS is down')), 'SQS is down'],
    ['some are refused', async () => ({ Failed: [{ Id: '0', Code: 'InternalError' }] }), 'SQS refused 1: InternalError'],
  ])('only logs it if %s: the change stands (D27)', async (_, answer, message) => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {});
    await queue(answer).notifier.changed(reserves(1, 'reserve'), reserves(1, 'registered'), 'alice');
    expect(error).toHaveBeenCalledExactlyOnceWith(expect.any(String), { tournamentId: expect.any(String), error: expect.objectContaining({ message }) });
  });

  it.each([{}, { Failed: [] }])('logs nothing when all are taken: %j', async (answer) => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {});
    await queue(async () => answer).notifier.changed(reserves(1, 'reserve'), reserves(1, 'registered'), 'alice');
    expect(error).not.toHaveBeenCalled();
  });

  it("gives up on a queue that doesn't answer, as the player is waiting", async () => {
    for (const [name, value] of Object.entries({ AWS_REGION: 'eu-west-2', AWS_ACCESS_KEY_ID: 'x', AWS_SECRET_ACCESS_KEY: 'x' })) vi.stubEnv(name, value);
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {});
    const silent = createServer(() => {});
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const notifier = notifierOf({ tournamentEmailsQueueUrl: `http://127.0.0.1:${(silent.address() as AddressInfo).port}/1/emails.fifo` });
    try {
      await notifier.changed(reserves(1, 'reserve'), reserves(1, 'registered'), 'alice');
      expect(error).toHaveBeenCalledExactlyOnceWith(expect.any(String), { tournamentId: expect.any(String), error: expect.objectContaining({ name: 'TimeoutError' }) });
    } finally {
      vi.unstubAllEnvs();
      silent.closeAllConnections();
      silent.close();
    }
  });

  it('goes nowhere without a queue', () => {
    expect(notifierOf({ tournamentEmailsQueueUrl: null })).toBe(NO_NOTIFIER);
    expect(notifierOf({ tournamentEmailsQueueUrl: 'https://queue' })).toBeInstanceOf(SqsRegistrationNotifier);
  });
});

describe('whose address', () => {
  const recipients = (Item?: Record<string, unknown>) => {
    const get = vi.fn(async () => ({ Item }));
    return { get, of: () => new DynamoDbEmailRecipients(get, 'users').addressOf('s-ann') };
  };

  it("reads only what it needs of the player, as it is now", async () => {
    const { get, of } = recipients({ idpSubject: 's-ann', email: ADDRESS });
    expect(await of()).toBe(ADDRESS);
    expect(get).toHaveBeenCalledExactlyOnceWith({
      TableName: 'users', Key: { idpSubject: 's-ann' }, ProjectionExpression: 'idpSubject, email, tournamentEmails', ConsistentRead: true,
    });
  });

  it.each<[string, Record<string, unknown> | undefined, string | undefined]>([
    ['turned on again', { email: ADDRESS, tournamentEmails: true }, ADDRESS],
    ['turned off', { email: ADDRESS, tournamentEmails: false }, undefined],
    ['no address', { idpSubject: 's-ann' }, undefined],
    ['an account that is gone', undefined, undefined],
  ])('%s', async (_, item, address) => {
    expect(await recipients(item).of()).toBe(address);
  });
});

describe('sending', () => {
  const event = (...bodies: unknown[]) => ({ Records: bodies.map((body) => ({ body: JSON.stringify(body) })) }) as SQSEvent;
  const handlerFor = (address: string | undefined, send: Mailer['send'] = async () => {}) => {
    const addressOf = vi.fn(async (_: string) => address);
    return { addressOf, handle: createEmailHandler({ addressOf }, { send }, APP) };
  };

  it('sends each to its player', async () => {
    const sent: [string, EmailText][] = [];
    const { addressOf, handle } = handlerFor(ADDRESS, async (...email) => void sent.push(email));
    await handle(event(EMAIL, { ...EMAIL, kind: 'place' }));
    expect(addressOf.mock.calls).toEqual([['s-ann'], ['s-ann']]);
    expect(sent).toEqual([[ADDRESS, emailText(EMAIL, APP)], [ADDRESS, emailText({ ...EMAIL, kind: 'place' }, APP)]]);
  });

  it("sends nothing to someone who doesn't want them", async () => {
    const send = vi.fn(async () => {});
    await handlerFor(undefined, send).handle(event(EMAIL));
    expect(send).not.toHaveBeenCalled();
  });

  it('fails on a message it cannot read, or an email that is not taken, so that it is tried again', async () => {
    await expect(handlerFor(ADDRESS).handle(event({ kind: 'other' }))).rejects.toThrow();
    await expect(handlerFor(ADDRESS, () => Promise.reject(new Error('no'))).handle(event(EMAIL))).rejects.toThrow('no');
  });

  it('logs no address (D28)', async () => {
    const info = vi.spyOn(logger, 'info').mockImplementation(() => {});
    await handlerFor(ADDRESS).handle(event(EMAIL));
    expect(info).toHaveBeenCalledOnce();
    expect(JSON.stringify(info.mock.calls)).not.toContain(ADDRESS);
  });
});

describe('SesMailer', () => {
  const addresses = { from: 'Dartsy <from@dartsy.test>', replyTo: 'reply@dartsy.test' };
  const mailer = (send: (command: { input: unknown }) => Promise<unknown>) => new SesMailer({ send } as unknown as SESv2Client, addresses);

  it('sends HTML and plain text from Dartsy, with replies and reports of bounces to us', async () => {
    const send = vi.fn(async (_: { input: unknown }) => ({}));
    await mailer(send).send(ADDRESS, { subject: 'Hello', text: 'Hi', html: '<p>Hi</p>' });
    expect(send.mock.calls[0]![0].input).toEqual({
      FromEmailAddress: addresses.from,
      ReplyToAddresses: [addresses.replyTo],
      FeedbackForwardingEmailAddress: addresses.replyTo,
      Destination: { ToAddresses: [ADDRESS] },
      Content: { Simple: { Subject: { Data: 'Hello', Charset: 'UTF-8' }, Body: { Text: { Data: 'Hi', Charset: 'UTF-8' }, Html: { Data: '<p>Hi</p>', Charset: 'UTF-8' } } } },
    });
  });

  it.each([
    [Object.assign(new Error(`Email address is not verified: ${ADDRESS}`), { name: 'MessageRejected' }), 'MessageRejected'],
    [ADDRESS, 'unknown error'],
  ])("fails with what kind of error it was, and not the address in it (D28)", async (thrown, kind) => {
    const error = await mailer(() => Promise.reject(thrown)).send(ADDRESS, { subject: 'Hello', text: 'Hi', html: '<p>Hi</p>' }).catch((e: Error) => e);
    expect(error).toEqual(new Error(`SES didn't take the email: ${kind}`));
    expect((error as Error).cause).toBeUndefined();
  });
});
