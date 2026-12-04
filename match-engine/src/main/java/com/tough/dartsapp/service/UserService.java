package com.tough.dartsapp.service;

import com.tough.dartsapp.client.CognitoUserInfoClient;
import com.tough.dartsapp.exception.ConcurrentUserUpdateException;
import com.tough.dartsapp.exception.UserNotFoundException;
import com.tough.dartsapp.model.CognitoUserInfo;
import com.tough.dartsapp.model.LifetimeStats;
import com.tough.dartsapp.model.ProfileUpdate;
import com.tough.dartsapp.model.User;
import com.tough.dartsapp.model.UserInfo;
import com.tough.dartsapp.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;

import java.util.List;
import java.util.Optional;

@Service
public class UserService {

    private static final Logger LOGGER = LoggerFactory.getLogger(UserService.class);

    static final int MAX_SAVE_ATTEMPTS = 3;

    private final UserRepository userRepository;
    private final CognitoUserInfoClient cognitoUserInfoClient;

    @Autowired
    public UserService(UserRepository userRepository, CognitoUserInfoClient cognitoUserInfoClient) {
        this.userRepository = userRepository;
        this.cognitoUserInfoClient = cognitoUserInfoClient;
    }

    public Optional<User> findUser(String idpSubject) {
        return userRepository.findById(idpSubject);
    }

    /**
     * Returns the caller's user, creating it on their first sign-in. Safe to repeat: a user is only ever created
     * once, and an existing user is returned unchanged.
     */
    public User findOrRegister(Jwt jwt) {
        String idpSubject = jwt.getSubject();

        return userRepository.findById(idpSubject).orElseGet(() -> {
            // Access tokens don't carry name or email, so ask Cognito with the caller's own token.
            CognitoUserInfo userInfo = cognitoUserInfoClient.fetch(jwt.getTokenValue());

            User newUser = new User();
            newUser.setIdpSubject(idpSubject);
            newUser.setEmail(userInfo.email());
            newUser.setName(userInfo.name());
            newUser.setRoles(List.of("ROLE_USER"));

            if (userRepository.create(newUser)) {
                LOGGER.info("Created new user, Subject: {}, Name: {}", newUser.getIdpSubject(), newUser.getName());
                return newUser;
            }

            // Another sign-in (e.g. a second browser tab) created this user between our read and our create.
            LOGGER.info("User {} was created by a concurrent sign-in; using the stored user", idpSubject);
            return userRepository.findById(idpSubject)
                    .orElseThrow(() -> new IllegalStateException("User " + idpSubject + " exists but could not be read"));
        });
    }

    public List<UserInfo> getRemoteUsers(String userSubject) {
        return userRepository.findAllExcept(userSubject);
    }

    public void updateUserProfile(String idpSubject, ProfileUpdate update) {
        // The user can be changed by match-completion-service (stats) between our read and our save. The save is
        // rejected if so (optimistic locking); re-read and re-apply the profile change to the latest copy.
        for (int attempt = 1; ; attempt++) {
            User existingUser = userRepository.findById(idpSubject)
                    .orElseThrow(() -> new UserNotFoundException("User not found with id: " + idpSubject));

            // only name and location should be modifiable
            existingUser.setName(update.name());
            existingUser.setLocation(update.location());

            try {
                userRepository.save(existingUser);
                return;
            } catch (ConditionalCheckFailedException e) {
                if (attempt >= MAX_SAVE_ATTEMPTS) {
                    throw new ConcurrentUserUpdateException(
                            "User " + idpSubject + " was modified concurrently; profile not updated", e);
                }
                LOGGER.warn("User {} was modified concurrently; retrying profile update (attempt {} of {})",
                        idpSubject, attempt + 1, MAX_SAVE_ATTEMPTS);
            }
        }
    }

    public LifetimeStats getLifetimeStatsForUser(String userId) {
        return userRepository.findById(userId)
                .map(User::getLifetimeStats)
                .orElse(new LifetimeStats());
    }
}
