package com.tough.dartsapp.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtClaimValidator;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.web.SecurityFilterChain;

import static org.springframework.security.config.Customizer.withDefaults;

/**
 * match-engine is an OAuth2 resource server: every request except CORS preflights and the WebSocket handshake needs a
 * Cognito access token in {@code Authorization: Bearer}. The STOMP layer is authenticated separately, see
 * {@link com.tough.dartsapp.security.StompAuthChannelInterceptor}.
 */
@Configuration
@EnableWebSecurity
public class SecurityConfig {

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http
                // Uses the CORS mapping in WebConfig, and runs it before authentication so preflights get through.
                .cors(withDefaults())
                // Bearer tokens aren't sent automatically by the browser, so CSRF doesn't apply.
                .csrf(AbstractHttpConfigurer::disable)
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                        // SockJS can't send headers on the handshake; the token goes in the STOMP CONNECT frame.
                        .requestMatchers("/ws/**").permitAll()
                        // So a 404/400 from a controller isn't turned into a 401 when it's rendered.
                        .requestMatchers("/error").permitAll()
                        .anyRequest().authenticated())
                .oauth2ResourceServer(oauth2 -> oauth2.jwt(withDefaults()));

        return http.build();
    }

    /**
     * Built from the pool's well-known JWKS URI rather than by OIDC discovery, so startup doesn't need the network.
     * The keys are fetched on the first request and cached.
     */
    @Bean
    public JwtDecoder jwtDecoder(@Value("${spring.security.oauth2.resourceserver.jwt.issuer-uri}") String issuerUri,
                                 @Value("${cognito.app-client-id}") String appClientId) {
        if (issuerUri.endsWith("/") || appClientId.isBlank()) {
            throw new IllegalStateException(
                    "Cognito is not configured: set COGNITO_USER_POOL_ID and COGNITO_APP_CLIENT_ID (and COGNITO_DOMAIN)");
        }

        NimbusJwtDecoder decoder = NimbusJwtDecoder.withJwkSetUri(issuerUri + "/.well-known/jwks.json").build();
        decoder.setJwtValidator(cognitoAccessTokenValidator(issuerUri, appClientId));
        return decoder;
    }

    /**
     * Issuer and expiry, plus the two checks Cognito needs instead of an audience check (its access tokens have no
     * {@code aud}): it must be an access token, not an ID token, and it must have been issued to our app client.
     */
    static OAuth2TokenValidator<Jwt> cognitoAccessTokenValidator(String issuerUri, String appClientId) {
        return new DelegatingOAuth2TokenValidator<>(
                JwtValidators.createDefaultWithIssuer(issuerUri),
                new JwtClaimValidator<String>("token_use", "access"::equals),
                new JwtClaimValidator<String>("client_id", appClientId::equals));
    }
}
