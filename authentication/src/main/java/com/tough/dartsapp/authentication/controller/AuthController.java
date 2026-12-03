package com.tough.dartsapp.authentication.controller;

import com.tough.dartsapp.authentication.model.User;
import com.tough.dartsapp.authentication.service.AuthService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

@Controller
public class AuthController {

    private static final Logger LOGGER = LoggerFactory.getLogger(AuthController.class);

    private final AuthService authService;

    @Autowired
    public AuthController(AuthService authService) {
        this.authService = authService;
    }

    @GetMapping("auth/status")
    public ResponseEntity<User> authStatus(@AuthenticationPrincipal OidcUser oidcUser) {
        LOGGER.info("GET auth/status request received");

        if (oidcUser == null || oidcUser.getSubject() == null || oidcUser.getSubject().isBlank()) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }

        return ResponseEntity.ok(authService.getAuthenticatedUserDetails(oidcUser.getSubject()));
    }
}
