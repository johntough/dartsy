package com.tough.dartsapp.matchcompletion.repository.integration;

import com.tough.dartsapp.matchcompletion.model.LifetimeStats;
import com.tough.dartsapp.matchcompletion.model.User;
import com.tough.dartsapp.matchcompletion.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class UserRepositoryIntegrationTest {

    private String tableName;
    private UserRepository userRepository;

    @BeforeEach
    void setUp() {
        tableName = DynamoDbLocal.createTable("users", "idpSubject");
        userRepository = new UserRepository(DynamoDbLocal.enhancedClient(), tableName);
    }

    @Test
    void saveAndFindByIdRoundTripsEveryFieldIncludingAllLifetimeStats() {
        LifetimeStats stats = new LifetimeStats();
        stats.setGamesPlayed(10);
        stats.setGamesWon(6);
        stats.setHighestCheckout(121);
        stats.setBestLeg(14);
        stats.setOneHundredPlusScores(30);
        stats.setOneHundredFortyPlusScores(12);
        stats.setOneHundredEightyScores(3);
        stats.setNumberOfDartsThrown(600);
        stats.setTotalScore(15000);

        User user = new User();
        user.setIdpSubject("player-1");
        user.setEmail("player@example.com");
        user.setName("Player One");
        user.setLocation("Leeds");
        user.setRoles(List.of("ROLE_USER"));
        user.setLifetimeStats(stats);
        userRepository.save(user);

        User loaded = userRepository.findById("player-1").orElseThrow();

        assertThat(loaded.getEmail()).isEqualTo("player@example.com");
        assertThat(loaded.getName()).isEqualTo("Player One");
        assertThat(loaded.getLocation()).isEqualTo("Leeds");
        assertThat(loaded.getRoles()).containsExactly("ROLE_USER");
        assertThat(loaded.getVersion()).isEqualTo(1L);
        assertThat(loaded.getLifetimeStats()).usingRecursiveComparison().isEqualTo(stats);
    }

    @Test
    void savingStatsKeepsAttributesWrittenByTheOtherServices() {
        // Shaped like the item match-engine creates on first sign-in (PUT /user/me).
        DynamoDbLocal.client().putItem(request -> request.tableName(tableName).item(Map.of(
                "idpSubject", AttributeValue.fromS("player-1"),
                "email", AttributeValue.fromS("player@example.com"),
                "name", AttributeValue.fromS("Player One"),
                "location", AttributeValue.fromS("Leeds"),
                "roles", AttributeValue.fromL(List.of(AttributeValue.fromS("ROLE_USER"))),
                "version", AttributeValue.fromN("1"))));

        User user = userRepository.findById("player-1").orElseThrow();
        user.setLifetimeStats(new LifetimeStats());
        user.getLifetimeStats().incrementGamesPlayed();
        userRepository.save(user);

        Map<String, AttributeValue> item = DynamoDbLocal.client()
                .getItem(request -> request.tableName(tableName)
                        .key(Map.of("idpSubject", AttributeValue.fromS("player-1"))))
                .item();

        assertThat(item.get("email").s()).isEqualTo("player@example.com");
        assertThat(item.get("name").s()).isEqualTo("Player One");
        assertThat(item.get("location").s()).isEqualTo("Leeds");
        assertThat(item.get("roles").l()).extracting(AttributeValue::s).containsExactly("ROLE_USER");
        assertThat(item.get("lifetimeStats").m().get("gamesPlayed").n()).isEqualTo("1");
        assertThat(item.get("version").n()).isEqualTo("2");
    }

    @Test
    void saveFromAnOutOfDateCopyIsRejected() {
        User user = new User();
        user.setIdpSubject("player-1");
        userRepository.save(user);

        User firstCopy = userRepository.findById("player-1").orElseThrow();
        User secondCopy = userRepository.findById("player-1").orElseThrow();

        firstCopy.setName("First");
        userRepository.save(firstCopy);

        secondCopy.setName("Second");
        assertThatThrownBy(() -> userRepository.save(secondCopy))
                .isInstanceOf(ConditionalCheckFailedException.class);

        assertThat(userRepository.findById("player-1").orElseThrow().getName()).isEqualTo("First");
    }

    @Test
    void findByIdReturnsEmptyForMissingUser() {
        assertThat(userRepository.findById("missing")).isEmpty();
    }
}
