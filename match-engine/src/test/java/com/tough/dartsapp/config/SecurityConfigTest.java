package com.tough.dartsapp.config;

import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.jwt.Jwt;

import java.time.Instant;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class SecurityConfigTest {

    private static final String ISSUER = "https://cognito-idp.eu-west-2.amazonaws.com/eu-west-2_test";

    private final OAuth2TokenValidator<Jwt> validator = SecurityConfig.cognitoAccessTokenValidator(ISSUER, "test-client");

    @Test
    void acceptsAnAccessTokenForOurClient() {
        assertThat(validator.validate(token(b -> {})).hasErrors()).isFalse();
    }

    @Test
    void rejectsAnIdToken() {
        assertThat(validator.validate(token(b -> b.claim("token_use", "id"))).hasErrors()).isTrue();
    }

    @Test
    void rejectsATokenForAnotherClient() {
        assertThat(validator.validate(token(b -> b.claim("client_id", "other-client"))).hasErrors()).isTrue();
    }

    @Test
    void rejectsATokenFromAnotherIssuer() {
        assertThat(validator.validate(token(b -> b.issuer("https://cognito-idp.eu-west-2.amazonaws.com/other"))).hasErrors()).isTrue();
    }

    @Test
    void rejectsAnExpiredToken() {
        assertThat(validator.validate(token(b -> b
                .issuedAt(Instant.now().minusSeconds(3600))
                .expiresAt(Instant.now().minusSeconds(1800)))).hasErrors()).isTrue();
    }

    @Test
    void refusesToStartWithoutCognitoConfiguration() {
        SecurityConfig config = new SecurityConfig();
        assertThatThrownBy(() -> config.jwtDecoder("https://cognito-idp.eu-west-2.amazonaws.com/", "test-client"))
                .isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> config.jwtDecoder(ISSUER, ""))
                .isInstanceOf(IllegalStateException.class);
    }

    private static Jwt token(Consumer<Jwt.Builder> customizer) {
        Jwt.Builder builder = Jwt.withTokenValue("token")
                .header("alg", "RS256")
                .issuer(ISSUER)
                .subject("user-a")
                .issuedAt(Instant.now())
                .expiresAt(Instant.now().plusSeconds(900))
                .claim("token_use", "access")
                .claim("client_id", "test-client");
        customizer.accept(builder);
        return builder.build();
    }
}
