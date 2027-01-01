import { type SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import type { Mailer } from './email-sender';
import type { EmailText } from './email-text';

const utf8 = (Data: string) => ({ Data, Charset: 'UTF-8' });

/** Amazon SES, from the app's own domain (spec: tournament-registration, D25). */
export class SesMailer implements Mailer {
  constructor(
    private readonly ses: Pick<SESv2Client, 'send'>,
    private readonly addresses: { from: string; replyTo: string },
  ) {}

  async send(address: string, { subject, text, html }: EmailText): Promise<void> {
    const { from, replyTo } = this.addresses;
    try {
      await this.ses.send(
        new SendEmailCommand({
          FromEmailAddress: from,
          ReplyToAddresses: [replyTo],
          // Where SES reports one that bounced or was marked as spam. Otherwise that goes to the From address, which nobody reads.
          FeedbackForwardingEmailAddress: replyTo,
          Destination: { ToAddresses: [address] },
          Content: { Simple: { Subject: utf8(subject), Body: { Text: utf8(text), Html: utf8(html) } } },
        }),
      );
    } catch (error) {
      // Without the original: SES's messages can name the address, and Lambda logs whatever is thrown (D28).
      throw new Error(`SES didn't take the email: ${error instanceof Error ? error.name : 'unknown error'}`);
    }
  }
}
