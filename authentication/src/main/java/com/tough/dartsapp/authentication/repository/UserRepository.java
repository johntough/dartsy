package com.tough.dartsapp.authentication.repository;

import com.tough.dartsapp.authentication.model.User;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Repository;
import software.amazon.awssdk.enhanced.dynamodb.DynamoDbEnhancedClient;
import software.amazon.awssdk.enhanced.dynamodb.DynamoDbTable;
import software.amazon.awssdk.enhanced.dynamodb.Expression;
import software.amazon.awssdk.enhanced.dynamodb.Key;
import software.amazon.awssdk.enhanced.dynamodb.TableSchema;
import software.amazon.awssdk.enhanced.dynamodb.model.PutItemEnhancedRequest;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;

import java.util.Optional;

@Repository
public class UserRepository {

    private static final Expression USER_DOES_NOT_EXIST = Expression.builder()
            .expression("attribute_not_exists(idpSubject)")
            .build();

    private final DynamoDbTable<User> table;

    public UserRepository(DynamoDbEnhancedClient enhancedClient,
                          @Value("${dynamodb.tables.users}") String tableName) {
        this.table = enhancedClient.table(tableName, TableSchema.fromBean(User.class));
    }

    public Optional<User> findById(String idpSubject) {
        return Optional.ofNullable(table.getItem(request -> request
                .key(Key.builder().partitionValue(idpSubject).build())
                .consistentRead(true)));
    }

    /**
     * Creates the user only if no user with the same idpSubject exists, so a create can never overwrite a user
     * who already has profile changes or stats.
     *
     * @return true if the user was created, false if a user with this idpSubject already existed
     */
    public boolean create(User user) {
        try {
            table.putItem(PutItemEnhancedRequest.builder(User.class)
                    .item(user)
                    .conditionExpression(USER_DOES_NOT_EXIST)
                    .build());
            return true;
        } catch (ConditionalCheckFailedException e) {
            return false;
        }
    }
}
