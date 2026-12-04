package com.tough.dartsapp.service;

import com.tough.dartsapp.client.CognitoUserInfoClient;
import com.tough.dartsapp.exception.ConcurrentUserUpdateException;
import com.tough.dartsapp.exception.UserNotFoundException;
import com.tough.dartsapp.model.CognitoUserInfo;
import com.tough.dartsapp.model.LifetimeStats;
import com.tough.dartsapp.model.ProfileUpdate;
import com.tough.dartsapp.model.User;
import com.tough.dartsapp.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.oauth2.jwt.Jwt;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;

import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class UserServiceTest {

    private UserRepository userRepository;
    private CognitoUserInfoClient cognitoUserInfoClient;
    private UserService userService;

    @BeforeEach
    void setUp() {
        userRepository = mock(UserRepository.class);
        cognitoUserInfoClient = mock(CognitoUserInfoClient.class);
        userService = new UserService(userRepository, cognitoUserInfoClient);
    }

    @Test
    void findOrRegisterReturnsAnExistingUserWithoutCallingUserInfo() {
        User existing = storedUser();
        when(userRepository.findById("player-1")).thenReturn(Optional.of(existing));

        assertThat(userService.findOrRegister(jwt())).isSameAs(existing);

        verifyNoInteractions(cognitoUserInfoClient);
        verify(userRepository, never()).create(any());
    }

    @Test
    void findOrRegisterCreatesANewUserFromUserInfo() {
        when(userRepository.findById("player-1")).thenReturn(Optional.empty());
        when(cognitoUserInfoClient.fetch("access-token")).thenReturn(new CognitoUserInfo("player@example.com", "Player One"));
        when(userRepository.create(any())).thenReturn(true);

        User created = userService.findOrRegister(jwt());

        ArgumentCaptor<User> captor = ArgumentCaptor.forClass(User.class);
        verify(userRepository).create(captor.capture());
        assertThat(captor.getValue()).isSameAs(created);
        assertThat(created.getIdpSubject()).isEqualTo("player-1");
        assertThat(created.getEmail()).isEqualTo("player@example.com");
        assertThat(created.getName()).isEqualTo("Player One");
        assertThat(created.getRoles()).containsExactly("ROLE_USER");
    }

    @Test
    void findOrRegisterReturnsTheStoredUserWhenAConcurrentSignInWonTheRace() {
        User stored = storedUser();
        when(userRepository.findById("player-1"))
                .thenReturn(Optional.empty())
                .thenReturn(Optional.of(stored));
        when(cognitoUserInfoClient.fetch("access-token")).thenReturn(new CognitoUserInfo("player@example.com", "Player One"));
        when(userRepository.create(any())).thenReturn(false);

        assertThat(userService.findOrRegister(jwt())).isSameAs(stored);
        verify(userRepository, times(2)).findById("player-1");
    }

    @Test
    void findOrRegisterThrowsWhenTheStoredUserCannotBeReadAfterALostRace() {
        when(userRepository.findById("player-1")).thenReturn(Optional.empty());
        when(cognitoUserInfoClient.fetch("access-token")).thenReturn(new CognitoUserInfo("player@example.com", "Player One"));
        when(userRepository.create(any())).thenReturn(false);

        assertThatThrownBy(() -> userService.findOrRegister(jwt()))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void updateUserProfileChangesOnlyNameAndLocation() {
        User existing = storedUser();
        when(userRepository.findById("player-1")).thenReturn(Optional.of(existing));

        userService.updateUserProfile("player-1", new ProfileUpdate("New Name", "York"));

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

        userService.updateUserProfile("player-1", update("New Name"));

        verify(userRepository).save(latestCopy);
        assertThat(latestCopy.getName()).isEqualTo("New Name");
        assertThat(latestCopy.getLifetimeStats().getGamesPlayed()).isEqualTo(5);
    }

    @Test
    void updateUserProfileGivesUpAfterMaxAttempts() {
        when(userRepository.findById("player-1")).thenAnswer(invocation -> Optional.of(storedUser()));
        doThrow(conflict()).when(userRepository).save(any());

        assertThatThrownBy(() -> userService.updateUserProfile("player-1", update("New Name")))
                .isInstanceOf(ConcurrentUserUpdateException.class);

        verify(userRepository, times(UserService.MAX_SAVE_ATTEMPTS)).save(any());
    }

    @Test
    void updateUserProfileThrowsWhenUserDoesNotExist() {
        when(userRepository.findById("player-1")).thenReturn(Optional.empty());

        assertThatThrownBy(() -> userService.updateUserProfile("player-1", update("New Name")))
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

    private static ProfileUpdate update(String name) {
        return new ProfileUpdate(name, null);
    }

    private static Jwt jwt() {
        return Jwt.withTokenValue("access-token")
                .header("alg", "RS256")
                .subject("player-1")
                .build();
    }

    private static ConditionalCheckFailedException conflict() {
        return ConditionalCheckFailedException.builder().message("version mismatch").build();
    }
}
