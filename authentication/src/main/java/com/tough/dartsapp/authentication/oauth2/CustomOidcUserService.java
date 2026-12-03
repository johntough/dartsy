package com.tough.dartsapp.authentication.oauth2;

import com.tough.dartsapp.authentication.model.User;
import com.tough.dartsapp.authentication.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserRequest;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserService;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.stereotype.Service;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Service
public class CustomOidcUserService extends OidcUserService {

    private static final Logger LOGGER = LoggerFactory.getLogger(CustomOidcUserService.class);

    private final UserRepository userRepository;

    @Autowired
    public CustomOidcUserService(UserRepository userRepository) {
        this.userRepository = userRepository;
    }

    @Override
    public OidcUser loadUser(OidcUserRequest userRequest) throws OAuth2AuthenticationException {
        OidcUser oidcUser = super.loadUser(userRequest);

        Map<String, Object> claims = new HashMap<>(oidcUser.getClaims());
        claims.put("idp", userRequest.getClientRegistration().getRegistrationId());

        User appUser = findOrCreateUser(oidcUser);

        return new DefaultOidcUser(
                appUser.getAuthorities(),
                new OidcIdToken(
                    oidcUser.getIdToken().getTokenValue(),
                    oidcUser.getIdToken().getIssuedAt(),
                    oidcUser.getIdToken().getExpiresAt(),
                    claims
                ),
                oidcUser.getUserInfo(),
                "sub"
        );
    }

    private User findOrCreateUser(OidcUser oidcUser) {
        String idpSubject = oidcUser.getAttribute("sub");

        return userRepository.findById(idpSubject).orElseGet(() -> {
            User newUser = new User();
            newUser.setIdpSubject(idpSubject);
            newUser.setEmail(oidcUser.getAttribute("email"));
            newUser.setName(oidcUser.getAttribute("name"));
            newUser.setRoles(List.of("ROLE_USER"));

            if (userRepository.create(newUser)) {
                LOGGER.info("Created new user, Subject: {}, Name: {}", newUser.getIdpSubject(), newUser.getName());
                return newUser;
            }

            // Another login (e.g. a second browser tab) created this user between our read and our create.
            LOGGER.info("User {} was created by a concurrent login; using the stored user", idpSubject);
            return userRepository.findById(idpSubject)
                    .orElseThrow(() -> new IllegalStateException("User " + idpSubject + " exists but could not be read"));
        });
    }
}