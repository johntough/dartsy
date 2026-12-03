package com.tough.dartsapp.authentication.repository.integration;

import com.tough.dartsapp.authentication.model.User;
import com.tough.dartsapp.authentication.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;

class UserRepositoryIntegrationTest {

    private UserRepository userRepository;

    @BeforeEach
    void setUp() {
        String tableName = DynamoDbLocal.createTable("users", "idpSubject");
        userRepository = new UserRepository(DynamoDbLocal.enhancedClient(), tableName);
    }

    @Test
    void testCreateAndFindByIdRoundTripsEveryField() {
        User user = user("test-subject", "test-name");
        user.setLocation("Leeds");
        user.setRoles(List.of("ROLE_USER", "ROLE_ADMIN"));

        assertTrue(userRepository.create(user));

        User returnedUser = userRepository.findById("test-subject")
                .orElseThrow(() -> new AssertionError("User not found"));

        assertEquals("test-subject", returnedUser.getIdpSubject());
        assertEquals("test-name", returnedUser.getName());
        assertEquals("test@email.address", returnedUser.getEmail());
        assertEquals("Leeds", returnedUser.getLocation());
        assertEquals(List.of("ROLE_USER", "ROLE_ADMIN"), returnedUser.getRoles());
        assertTrue(returnedUser.getAuthorities().contains(new SimpleGrantedAuthority("ROLE_ADMIN")));
        assertEquals(1L, returnedUser.getVersion());
    }

    @Test
    void testCreateDoesNotOverwriteExistingUser() {
        User original = user("test-subject", "original-name");
        original.setRoles(List.of("ROLE_USER", "ROLE_ADMIN"));
        assertTrue(userRepository.create(original));

        User duplicate = user("test-subject", "duplicate-name");
        duplicate.setRoles(List.of("ROLE_USER"));

        assertFalse(userRepository.create(duplicate));

        User stored = userRepository.findById("test-subject").orElseThrow();
        assertEquals("original-name", stored.getName());
        assertEquals(List.of("ROLE_USER", "ROLE_ADMIN"), stored.getRoles());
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
        user.setRoles(List.of("ROLE_USER"));
        return user;
    }
}
