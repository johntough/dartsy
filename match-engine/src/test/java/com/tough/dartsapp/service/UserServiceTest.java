package com.tough.dartsapp.service;

import com.tough.dartsapp.exception.ConcurrentUserUpdateException;
import com.tough.dartsapp.exception.UserNotFoundException;
import com.tough.dartsapp.model.LifetimeStats;
import com.tough.dartsapp.model.User;
import com.tough.dartsapp.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;

import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class UserServiceTest {

    private UserRepository userRepository;
    private UserService userService;

    @BeforeEach
    void setUp() {
        userRepository = mock(UserRepository.class);
        userService = new UserService(userRepository);
    }

    @Test
    void updateUserProfileChangesOnlyNameAndLocation() {
        User existing = storedUser();
        when(userRepository.findById("player-1")).thenReturn(Optional.of(existing));

        User update = new User();
        update.setIdpSubject("player-1");
        update.setName("New Name");
        update.setLocation("York");
        update.setEmail("attacker@example.com");
        update.setRoles(List.of("ROLE_ADMIN"));

        userService.updateUserProfile(update);

        verify(userRepository).save(existing);
        assertThat(existing.getName()).isEqualTo("New Name");
        assertThat(existing.getLocation()).isEqualTo("York");
        assertThat(existing.getEmail()).isEqualTo("player@example.com");
        assertThat(existing.getRoles()).containsExactly("ROLE_USER");
    }

    @Test
    void updateUserProfileRetriesAgainstTheLatestCopyOnConflict() {
        User staleCopy = storedUser();
        User latestCopy = storedUser();
        latestCopy.getLifetimeStats().setGamesPlayed(5);
        when(userRepository.findById("player-1"))
                .thenReturn(Optional.of(staleCopy))
                .thenReturn(Optional.of(latestCopy));
        doThrow(conflict()).doNothing().when(userRepository).save(any());

        userService.updateUserProfile(update("New Name"));

        verify(userRepository).save(latestCopy);
        assertThat(latestCopy.getName()).isEqualTo("New Name");
        assertThat(latestCopy.getLifetimeStats().getGamesPlayed()).isEqualTo(5);
    }

    @Test
    void updateUserProfileGivesUpAfterMaxAttempts() {
        when(userRepository.findById("player-1")).thenAnswer(invocation -> Optional.of(storedUser()));
        doThrow(conflict()).when(userRepository).save(any());

        assertThatThrownBy(() -> userService.updateUserProfile(update("New Name")))
                .isInstanceOf(ConcurrentUserUpdateException.class);

        verify(userRepository, times(UserService.MAX_SAVE_ATTEMPTS)).save(any());
    }

    @Test
    void updateUserProfileThrowsWhenUserDoesNotExist() {
        when(userRepository.findById("player-1")).thenReturn(Optional.empty());

        assertThatThrownBy(() -> userService.updateUserProfile(update("New Name")))
                .isInstanceOf(UserNotFoundException.class);

        verify(userRepository, never()).save(any());
    }

    @Test
    void getLifetimeStatsReturnsEmptyStatsForUserWithoutStats() {
        when(userRepository.findById("player-1")).thenReturn(Optional.of(new User()));

        assertThat(userService.getLifetimeStatsForUser("player-1").getGamesPlayed()).isZero();
    }

    private static User storedUser() {
        User user = new User();
        user.setIdpSubject("player-1");
        user.setName("Old Name");
        user.setEmail("player@example.com");
        user.setRoles(List.of("ROLE_USER"));
        user.setLifetimeStats(new LifetimeStats());
        return user;
    }

    private static User update(String name) {
        User update = new User();
        update.setIdpSubject("player-1");
        update.setName(name);
        return update;
    }

    private static ConditionalCheckFailedException conflict() {
        return ConditionalCheckFailedException.builder().message("version mismatch").build();
    }
}
