import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { expect, it } from 'vitest';
import { DynamoDbEmailRecipients } from '../src/email-recipients';
import { useDynamoDbLocal } from './dynamodb-local';

const dynamo = useDynamoDbLocal();

it("finds a player's address, unless they've turned emails off or are gone", async () => {
  const table = await dynamo.createTable('users', 'idpSubject');
  const users = [
    { idpSubject: 'ann', email: 'ann@example.test', name: 'Ann' },
    { idpSubject: 'bob', email: 'bob@example.test', tournamentEmails: false },
  ];
  for (const Item of users) await dynamo.client.send(new PutCommand({ TableName: table, Item }));
  const recipients = new DynamoDbEmailRecipients((query) => dynamo.client.send(new GetCommand(query)), table);
  expect(await Promise.all(['ann', 'bob', 'cat'].map((who) => recipients.addressOf(who)))).toEqual(['ann@example.test', undefined, undefined]);
});
