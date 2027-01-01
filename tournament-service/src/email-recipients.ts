import type { GetCommandInput } from '@aws-sdk/lib-dynamodb';
import { EMAIL_ATTRIBUTES } from './email-attributes';
import type { EmailRecipients } from './email-sender';

/** The shared users table, of which this reads only EMAIL_ATTRIBUTES. */
export class DynamoDbEmailRecipients implements EmailRecipients {
  constructor(
    private readonly get: (query: GetCommandInput) => Promise<{ Item?: Record<string, unknown> | undefined }>,
    private readonly tableName: string,
  ) {}

  async addressOf(subject: string): Promise<string | undefined> {
    const { Item } = await this.get({
      TableName: this.tableName,
      Key: { idpSubject: subject },
      ProjectionExpression: EMAIL_ATTRIBUTES.join(', '),
      // So that turning them off works at once.
      ConsistentRead: true,
    });
    // On unless they've turned them off (D29).
    return Item === undefined || Item.tournamentEmails === false ? undefined : ((Item.email as string | undefined) ?? undefined);
  }
}
