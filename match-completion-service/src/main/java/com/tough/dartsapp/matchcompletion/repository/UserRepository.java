package com.tough.dartsapp.matchcompletion.repository;

import com.tough.dartsapp.matchcompletion.model.User;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Repository;
import software.amazon.awssdk.enhanced.dynamodb.DynamoDbEnhancedClient;
import software.amazon.awssdk.enhanced.dynamodb.DynamoDbTable;
import software.amazon.awssdk.enhanced.dynamodb.Key;
import software.amazon.awssdk.enhanced.dynamodb.TableSchema;

import java.util.Optional;

@Repository
public class UserRepository {

    private final DynamoDbTable<User> table;

    public UserRepository(DynamoDbEnhancedClient enhancedClient,
                          @Value("${dynamodb.tables.users}") String tableName) {
        this.table = enhancedClient.table(tableName, TableSchema.fromBean(User.class));
    }

    /** Strongly consistent, so a read-modify-write starts from the latest version. */
    public Optional<User> findById(String idpSubject) {
        return Optional.ofNullable(table.getItem(request -> request
                .key(Key.builder().partitionValue(idpSubject).build())
                .consistentRead(true)));
    }

    /**
     * Replaces the whole item. Throws
     * {@link software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException} if the item has been
     * changed since {@code user} was read (its version no longer matches).
     */
    public void save(User user) {
        table.putItem(user);
    }
}
