package com.tough.dartsapp.service;

import com.tough.dartsapp.exception.ConcurrentUserUpdateException;
import com.tough.dartsapp.exception.UserNotFoundException;
import com.tough.dartsapp.model.LifetimeStats;
import com.tough.dartsapp.model.User;
import com.tough.dartsapp.model.UserInfo;
import com.tough.dartsapp.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;

import java.util.List;

@Service
public class UserService {

    private static final Logger LOGGER = LoggerFactory.getLogger(UserService.class);

    static final int MAX_SAVE_ATTEMPTS = 3;

    private final UserRepository userRepository;

    @Autowired
    public UserService(UserRepository userRepository) {
        this.userRepository = userRepository;
    }

    public List<UserInfo> getRemoteUsers(String userSubject) {
        return userRepository.findAllExcept(userSubject);
    }

    public void updateUserProfile(User updatedUser) {
        // The user can be changed by match-completion-service (stats) between our read and our save. The save is
        // rejected if so (optimistic locking); re-read and re-apply the profile change to the latest copy.
        for (int attempt = 1; ; attempt++) {
            User existingUser = userRepository.findById(updatedUser.getIdpSubject())
                    .orElseThrow(() -> new UserNotFoundException("User not found with id: " + updatedUser.getIdpSubject()));

            // only name and location should be modifiable
            existingUser.setName(updatedUser.getName());
            existingUser.setLocation(updatedUser.getLocation());

            try {
                userRepository.save(existingUser);
                return;
            } catch (ConditionalCheckFailedException e) {
                if (attempt >= MAX_SAVE_ATTEMPTS) {
                    throw new ConcurrentUserUpdateException(
                            "User " + updatedUser.getIdpSubject() + " was modified concurrently; profile not updated", e);
                }
                LOGGER.warn("User {} was modified concurrently; retrying profile update (attempt {} of {})",
                        updatedUser.getIdpSubject(), attempt + 1, MAX_SAVE_ATTEMPTS);
            }
        }
    }

    public LifetimeStats getLifetimeStatsForUser(String userId) {
        return userRepository.findById(userId)
                .map(User::getLifetimeStats)
                .orElse(new LifetimeStats());
    }
}