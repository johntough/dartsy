package com.tough.dartsapp.repository.integration;

import com.tough.dartsapp.model.LifetimeStats;
import com.tough.dartsapp.model.User;
import com.tough.dartsapp.model.UserInfo;
import com.tough.dartsapp.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;

public class UserRepositoryIntegrationTest {

    private String tableName;
    private UserRepository userRepository;

    @BeforeEach
    void setUp() {
        tableName = DynamoDbLocal.createTable("users", "idpSubject");
        userRepository = new UserRepository(DynamoDbLocal.enhancedClient(), tableName);
    }

    @Test
    void testSaveAndFindByIdRoundTripsEveryField() {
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

        User user = user("test-subject", "test-name");
        user.setLocation("Leeds");
        user.setRoles(List.of("ROLE_USER"));
        user.setLifetimeStats(stats);
        userRepository.save(user);

        User returnedUser = userRepository.findById("test-subject")
                .orElseThrow(() -> new AssertionError("User not found"));

        assertEquals("test-name", returnedUser.getName());
        assertEquals("test@email.address", returnedUser.getEmail());
        assertEquals("test-subject", returnedUser.getIdpSubject());
        assertEquals("Leeds", returnedUser.getLocation());
        assertEquals(List.of("ROLE_USER"), returnedUser.getRoles());
        assertEquals(1L, returnedUser.getVersion());

        LifetimeStats returnedStats = returnedUser.getLifetimeStats();
        assertEquals(10, returnedStats.getGamesPlayed());
        assertEquals(6, returnedStats.getGamesWon());
        assertEquals(121, returnedStats.getHighestCheckout());
        assertEquals(14, returnedStats.getBestLeg());
        assertEquals(30, returnedStats.getOneHundredPlusScores());
        assertEquals(12, returnedStats.getOneHundredFortyPlusScores());
        assertEquals(3, returnedStats.getOneHundredEightyScores());
        assertEquals(600, returnedStats.getNumberOfDartsThrown());
        assertEquals(15000, returnedStats.getTotalScore());
    }

    @Test
    void testProfileSaveKeepsRolesAndStatsWrittenByOtherServices() {
        // Shaped like a user created on first sign-in and updated by match-completion-service.
        DynamoDbLocal.client().putItem(request -> request.tableName(tableName).item(Map.of(
                "idpSubject", AttributeValue.fromS("test-subject"),
                "email", AttributeValue.fromS("test@email.address"),
                "name", AttributeValue.fromS("test-name"),
                "roles", AttributeValue.fromL(List.of(AttributeValue.fromS("ROLE_USER"))),
                "lifetimeStats", AttributeValue.fromM(Map.of(
                        "gamesPlayed", AttributeValue.fromN("4"),
                        "gamesWon", AttributeValue.fromN("2"))),
                "version", AttributeValue.fromN("3"))));

        User user = userRepository.findById("test-subject").orElseThrow();
        user.setName("new-name");
        user.setLocation("York");
        userRepository.save(user);

        Map<String, AttributeValue> item = DynamoDbLocal.client()
                .getItem(request -> request.tableName(tableName)
                        .key(Map.of("idpSubject", AttributeValue.fromS("test-subject"))))
                .item();

        assertEquals("new-name", item.get("name").s());
        assertEquals("York", item.get("location").s());
        assertEquals("test@email.address", item.get("email").s());
        assertEquals("ROLE_USER", item.get("roles").l().getFirst().s());
        assertEquals("4", item.get("lifetimeStats").m().get("gamesPlayed").n());
        assertEquals("2", item.get("lifetimeStats").m().get("gamesWon").n());
        assertEquals("4", item.get("version").n());
    }

    @Test
    void testSaveFromAnOutOfDateCopyIsRejected() {
        userRepository.save(user("test-subject", "test-name"));

        User firstCopy = userRepository.findById("test-subject").orElseThrow();
        User secondCopy = userRepository.findById("test-subject").orElseThrow();

        firstCopy.setName("first");
        userRepository.save(firstCopy);

        secondCopy.setName("second");
        assertThrows(ConditionalCheckFailedException.class, () -> userRepository.save(secondCopy));
        assertEquals("first", userRepository.findById("test-subject").orElseThrow().getName());
    }

    @Test
    void testFindAllExceptExcludesTheCaller() {
        User user1 = user("test-subject-1", "test-name-1");
        userRepository.save(user1);

        User user2 = user("test-subject-2", "test-name-2");
        user2.setEmail("test-2@email.address");
        user2.setLocation("York");
        userRepository.save(user2);

        List<UserInfo> userList = userRepository.findAllExcept("test-subject-1");

        assertEquals(List.of(new UserInfo("test-subject-2", "test-name-2", "test-2@email.address", "York")), userList);
    }

    @Test
    void testCreateStoresANewUserAtVersionOne() {
        User user = user("test-subject", "test-name");
        user.setRoles(List.of("ROLE_USER"));

        assertTrue(userRepository.create(user));

        User stored = userRepository.findById("test-subject").orElseThrow();
        assertEquals("test-name", stored.getName());
        assertEquals(List.of("ROLE_USER"), stored.getRoles());
        assertEquals(1L, stored.getVersion());
    }

    @Test
    void testCreateDoesNotOverwriteAnExistingUser() {
        User existing = user("test-subject", "existing-name");
        existing.setLocation("Leeds");
        userRepository.save(existing);

        assertFalse(userRepository.create(user("test-subject", "new-name")));

        User stored = userRepository.findById("test-subject").orElseThrow();
        assertEquals("existing-name", stored.getName());
        assertEquals("Leeds", stored.getLocation());
        assertEquals(1L, stored.getVersion());
    }

    @Test
    void testFindByIdNoUsersExist() {
        Optional<User> users = userRepository.findById("test-subject");
        assertTrue(users.isEmpty());
    }

    private static User user(String idpSubject, String name) {
        User user = new User();
        user.setIdpSubject(idpSubject);
        user.setName(name);
        user.setEmail("test@email.address");
        return user;
    }
}
