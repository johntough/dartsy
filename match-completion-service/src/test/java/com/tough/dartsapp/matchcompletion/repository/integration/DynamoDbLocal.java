package com.tough.dartsapp.matchcompletion.repository.integration;

import org.testcontainers.containers.GenericContainer;
import org.testcontainers.utility.DockerImageName;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.enhanced.dynamodb.DynamoDbEnhancedClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeDefinition;
import software.amazon.awssdk.services.dynamodb.model.BillingMode;
import software.amazon.awssdk.services.dynamodb.model.KeySchemaElement;
import software.amazon.awssdk.services.dynamodb.model.KeyType;
import software.amazon.awssdk.services.dynamodb.model.ScalarAttributeType;

import java.net.URI;
import java.util.UUID;

/**
 * A DynamoDB Local container shared by all integration tests in this JVM. Each test creates its own uniquely named
 * table (same key schema as dynamodb/init.sh), so tests don't see each other's data.
 */
final class DynamoDbLocal {

    private static final GenericContainer<?> CONTAINER =
            new GenericContainer<>(DockerImageName.parse("amazon/dynamodb-local:2.6.1"))
                    .withCommand("-jar", "DynamoDBLocal.jar", "-inMemory", "-sharedDb")
                    .withExposedPorts(8000);

    private static DynamoDbClient client;

    private DynamoDbLocal() {
    }

    static synchronized DynamoDbClient client() {
        if (client == null) {
            CONTAINER.start();
            client = DynamoDbClient.builder()
                    .endpointOverride(URI.create("http://" + CONTAINER.getHost() + ":" + CONTAINER.getMappedPort(8000)))
                    .region(Region.EU_WEST_2)
                    .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create("x", "x")))
                    .build();
        }
        return client;
    }

    /** Built the same way as Spring Cloud AWS's auto-configured client, so the same default extensions apply. */
    static DynamoDbEnhancedClient enhancedClient() {
        return DynamoDbEnhancedClient.builder().dynamoDbClient(client()).build();
    }

    static String createTable(String prefix, String partitionKey) {
        String tableName = prefix + "-" + UUID.randomUUID();
        client().createTable(request -> request
                .tableName(tableName)
                .attributeDefinitions(AttributeDefinition.builder()
                        .attributeName(partitionKey).attributeType(ScalarAttributeType.S).build())
                .keySchema(KeySchemaElement.builder()
                        .attributeName(partitionKey).keyType(KeyType.HASH).build())
                .billingMode(BillingMode.PAY_PER_REQUEST));
        return tableName;
    }
}
