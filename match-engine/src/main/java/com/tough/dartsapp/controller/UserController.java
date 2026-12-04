package com.tough.dartsapp.controller;

import com.tough.dartsapp.model.LifetimeStats;
import com.tough.dartsapp.model.ProfileUpdate;
import com.tough.dartsapp.model.User;
import com.tough.dartsapp.model.UserInfo;
import com.tough.dartsapp.service.UserService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * The caller is always the user in their token. No endpoint takes a user ID, so one user can't act as another.
 */
@RestController
public class UserController {

    private static final Logger LOGGER = LoggerFactory.getLogger(UserController.class);

    private final UserService userService;

    @Autowired
    public UserController(UserService userService) {
        this.userService = userService;
    }

    @GetMapping("/remote/users")
    public ResponseEntity<List<UserInfo>> getUsers(@AuthenticationPrincipal Jwt jwt) {
        LOGGER.info("GET users called");

        List<UserInfo> users = userService.getRemoteUsers(jwt.getSubject());

        return ResponseEntity.ok().body(users);
    }

    /** Read only: 404 if the caller hasn't registered yet (the UI then calls PUT). */
    @GetMapping("/user/me")
    public ResponseEntity<User> getMe(@AuthenticationPrincipal Jwt jwt) {
        LOGGER.info("GET user/me called");

        return userService.findUser(jwt.getSubject())
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.notFound().build());
    }

    /** Registers the caller on first sign-in. Idempotent: returns the existing user if there is one. */
    @PutMapping("/user/me")
    public ResponseEntity<User> registerMe(@AuthenticationPrincipal Jwt jwt) {
        LOGGER.info("PUT user/me called");

        return ResponseEntity.ok(userService.findOrRegister(jwt));
    }

    @PutMapping("/user/me/profile")
    public ResponseEntity<Void> updateUserProfile(@RequestBody ProfileUpdate update, @AuthenticationPrincipal Jwt jwt) {
        LOGGER.info("PUT user/me/profile called");

        userService.updateUserProfile(jwt.getSubject(), update);

        return ResponseEntity.noContent().build();
    }

    @GetMapping("/user/me/lifetimeStats")
    public ResponseEntity<LifetimeStats> getLifetimeStats(@AuthenticationPrincipal Jwt jwt) {
        LOGGER.info("GET user/me/lifetimeStats called");

        LifetimeStats lifetimeStats = userService.getLifetimeStatsForUser(jwt.getSubject());

        return ResponseEntity.ok().body(lifetimeStats);
    }
}
