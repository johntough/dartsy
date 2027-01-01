import type { SQSEvent, SQSRecord } from 'aws-lambda';
import { logger } from './config';
import { type EmailText, emailText } from './email-text';
import { RegistrationEmailSchema } from './registration-emails';

/*
 * Sends the emails on the queue (spec: tournament-registration, D27-D30). The only code that reads a player's address, which
 * it passes to SES and nowhere else: not to a log, nor in an error, as Lambda logs those.
 */

export interface EmailRecipients {
  /** A player's address. Undefined if they've turned the emails off, have none, or have deleted their account. */
  addressOf(subject: string): Promise<string | undefined>;
}

export interface Mailer {
  send(address: string, email: EmailText): Promise<void>;
}

/**
 * One message at a time (the trigger's batch size), so a throw is for that message alone. It's tried again after the queue's
 * visibility timeout, and dead-lettered after the third.
 */
export function createEmailHandler(recipients: EmailRecipients, mailer: Mailer, appUrl: string) {
  const sendEmail = async ({ body }: SQSRecord) => {
    const email = RegistrationEmailSchema.parse(JSON.parse(body));
    const { kind, tournamentId } = email;
    const address = await recipients.addressOf(email.subject);
    if (address === undefined) {
      logger.info(`No ${kind} email: the player doesn't want it, or has no address`, { event: 'tournament_email_skipped', kind, tournamentId });
      return;
    }
    await mailer.send(address, emailText(email, appUrl));
    logger.info(`Sent a ${kind} email`, { event: 'tournament_email_sent', kind, tournamentId });
  };
  return async ({ Records }: SQSEvent): Promise<void> => {
    for (const record of Records) await sendEmail(record);
  };
}
