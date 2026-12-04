package com.tough.dartsapp.repository;

import com.tough.dartsapp.model.User;
import com.tough.dartsapp.model.UserInfo;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Repository;
import software.amazon.awssdk.enhanced.dynamodb.DynamoDbEnhancedClient;
import software.amazon.awssdk.enhanced.dynamodb.DynamoDbTable;
import software.amazon.awssdk.enhanced.dynamodb.Expression;
import software.amazon.awssdk.enhanced.dynamodb.Key;
import software.amazon.awssdk.enhanced.dynamodb.TableSchema;
import software.amazon.awssdk.enhanced.dynamodb.model.PutItemEnhancedRequest;
import software.amazon.awssdk.enhanced.dynamodb.model.ScanEnhancedRequest;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;

import java.util.List;
import java.util.Map;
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

    /**
     * Every user except the given one. This is a full table scan (DynamoDB has no "all keys except" query), reading
     * only the attributes needed for {@link UserInfo}; fine at the current number of users, revisit if it grows.
     */
    public List<UserInfo> findAllExcept(String idpSubject) {
        ScanEnhancedRequest request = ScanEnhancedRequest.builder()
                .attributesToProject("idpSubject", "name", "email", "location")
                .filterExpression(Expression.builder()
                        .expression("idpSubject <> :excluded")
                        .expressionValues(Map.of(":excluded", AttributeValue.fromS(idpSubject)))
                        .build())
                .build();

        return table.scan(request).items().stream()
                .map(user -> new UserInfo(user.getIdpSubject(), user.getName(), user.getEmail(), user.getLocation()))
                .toList();
    }
}
