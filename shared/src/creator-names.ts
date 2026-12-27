/** Players' profile names, for a new tournament's or league's "Run by ...". */
export interface CreatorNames {
  /** The player's name, or undefined if they have none or aren't registered. */
  findName(idpSubject: string): Promise<string | undefined>;
}

/** Shown as "Run by ..." for a creator with no name in their profile. */
export const UNNAMED_CREATOR = 'A Dartsy player';

/**
 * Who a tournament's creator, or a league's administrator, becomes once they've deleted their account. No account has
 * this subject (they're UUIDs), so nobody can act as them.
 */
export const DELETED_PLAYER = { subject: 'deleted', name: 'Deleted player' } as const;

/** The read below, as GetCommand takes it. */
export interface NameQuery {
  TableName: string;
  Key: { idpSubject: string };
  ConsistentRead: true;
  ProjectionExpression: string;
  ExpressionAttributeNames: Record<string, string>;
}

/**
 * Reads the shared users table, which match-engine and match-completion-service write. Asks for the key and name only:
 * the functions' roles allow no other attribute (infra/lib), so emails can't be read here. Each service passes in its
 * own client's GetItem, so that this package needs no AWS SDK.
 */
export class DynamoDbCreatorNames implements CreatorNames {
  constructor(
    private readonly get: (query: NameQuery) => Promise<{ Item?: Record<string, unknown> | undefined }>,
    private readonly tableName: string,
  ) {}

  /** Strongly consistent, so one made straight after a profile change has the new name. */
  async findName(idpSubject: string): Promise<string | undefined> {
    const { Item } = await this.get({
      TableName: this.tableName,
      Key: { idpSubject },
      ConsistentRead: true,
      // "name" is a DynamoDB reserved word, hence the placeholders.
      ProjectionExpression: '#idpSubject, #name',
      ExpressionAttributeNames: { '#idpSubject': 'idpSubject', '#name': 'name' },
    });
    return (Item?.name as string | null | undefined) ?? undefined;
  }
}
