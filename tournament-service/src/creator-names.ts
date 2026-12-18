import { type DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb';

/** Players' profile names, for a new tournament's "Run by ...". */
export interface CreatorNames {
  /** The player's name, or undefined if they have none or aren't registered. */
  findName(idpSubject: string): Promise<string | undefined>;
}

/**
 * Reads the shared users table, which match-engine and match-completion-service write. Asks for the key and name only:
 * the function's role allows no other attribute (infra/lib/tournament-service-stack.ts), so emails can't be read here.
 */
export class DynamoDbCreatorNames implements CreatorNames {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  /** Strongly consistent, so a tournament made straight after a profile change has the new name. */
  async findName(idpSubject: string): Promise<string | undefined> {
    const { Item } = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { idpSubject },
        ConsistentRead: true,
        // "name" is a DynamoDB reserved word, hence the placeholders.
        ProjectionExpression: '#idpSubject, #name',
        ExpressionAttributeNames: { '#idpSubject': 'idpSubject', '#name': 'name' },
      }),
    );
    return (Item?.name as string | null | undefined) ?? undefined;
  }
}
