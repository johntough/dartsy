import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { SESv2Client } from '@aws-sdk/client-sesv2';
import { DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb';
import { loadConfig } from './config';
import { DynamoDbEmailRecipients } from './email-recipients';
import { createEmailHandler } from './email-sender';
import { SesMailer } from './ses-mailer';

/*
 * Lambda entry point for the function that sends tournament emails, from its own queue and with its own role (spec:
 * tournament-registration, D27). Built from this service, which writes the messages.
 */
const config = loadConfig();
const documentClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

export const handler = createEmailHandler(
  new DynamoDbEmailRecipients((query) => documentClient.send(new GetCommand(query)), config.usersTableName),
  new SesMailer(new SESv2Client({}), { from: config.emailFrom, replyTo: config.emailReplyTo }),
  config.appUrl,
);
