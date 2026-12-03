package com.tough.dartsapp.authentication.service;

import com.tough.dartsapp.authentication.model.User;
import com.tough.dartsapp.authentication.oauth2.CustomOidcUserService;
import com.tough.dartsapp.authentication.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserRequest;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.core.OAuth2AccessToken;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class CustomOidcUserServiceTest {

    @Mock
    UserRepository userRepository;

    @InjectMocks
    CustomOidcUserService customOidcUserService;

    @Test
    void testLoadUserSuccessNewUser() {
        when(userRepository.findById(anyString())).thenReturn(Optional.empty());
        when(userRepository.create(any(User.class))).thenReturn(true);
        OidcUserRequest mockRequest = setupSpringSecurityMocks();

        OidcUser oidcUser = customOidcUserService.loadUser(mockRequest);

        assertNotNull(oidcUser);
        assertEquals(1, oidcUser.getAuthorities().size());
        assertTrue(oidcUser.getAuthorities().contains(new SimpleGrantedAuthority("ROLE_USER")));
        assertEquals("test-id-token", oidcUser.getIdToken().getTokenValue());

        ArgumentCaptor<User> created = ArgumentCaptor.forClass(User.class);
        verify(userRepository).create(created.capture());
        assertEquals("user123", created.getValue().getIdpSubject());
        assertEquals("test@example.com", created.getValue().getEmail());
        assertEquals(List.of("ROLE_USER"), created.getValue().getRoles());
    }

    @Test
    void testLoadUserNewUserCreatedByConcurrentLoginUsesStoredUser() {
        User storedUser = new User();
        storedUser.setIdpSubject("user123");
        storedUser.setRoles(List.of("ROLE_USER", "ROLE_ADMIN"));

        when(userRepository.findById("user123"))
                .thenReturn(Optional.empty())
                .thenReturn(Optional.of(storedUser));
        when(userRepository.create(any(User.class))).thenReturn(false);
        OidcUserRequest mockRequest = setupSpringSecurityMocks();

        OidcUser oidcUser = customOidcUserService.loadUser(mockRequest);

        // Authorities come from the stored user, not the one this login tried to create.
        assertEquals(2, oidcUser.getAuthorities().size());
        assertTrue(oidcUser.getAuthorities().contains(new SimpleGrantedAuthority("ROLE_ADMIN")));
        verify(userRepository, times(2)).findById("user123");
    }

    @Test
    void testLoadUserSuccessExistingUser() {
        User user = new User();
        user.setRoles(List.of("ROLE_USER"));

        when(userRepository.findById(anyString())).thenReturn(Optional.of(user));
        OidcUserRequest mockRequest = setupSpringSecurityMocks();

        OidcUser oidcUser = customOidcUserService.loadUser(mockRequest);

        assertNotNull(oidcUser);
        assertEquals(1, oidcUser.getAuthorities().size());
        assertTrue(oidcUser.getAuthorities().contains(new SimpleGrantedAuthority("ROLE_USER")));
        assertEquals("test-id-token", oidcUser.getIdToken().getTokenValue());
        verify(userRepository, never()).create(any());
    }

    private OidcUserRequest setupSpringSecurityMocks() {
        OidcUserRequest mockRequest = mock(OidcUserRequest.class);
        ClientRegistration mockClientReg = mock(ClientRegistration.class);
        ClientRegistration.ProviderDetails mockProviderDetails = mock(ClientRegistration.ProviderDetails.class);
        ClientRegistration.ProviderDetails.UserInfoEndpoint mockUserInfoEndpoint = mock(ClientRegistration.ProviderDetails.UserInfoEndpoint.class);

        when(mockRequest.getClientRegistration()).thenReturn(mockClientReg);
        when(mockClientReg.getProviderDetails()).thenReturn(mockProviderDetails);
        when(mockProviderDetails.getUserInfoEndpoint()).thenReturn(mockUserInfoEndpoint);

        when(mockRequest.getIdToken()).thenReturn(mockOidcIdToken());
        when(mockRequest.getAccessToken()).thenReturn(mockAccessToken());
        return mockRequest;
    }

    private OidcIdToken mockOidcIdToken() {
        return new OidcIdToken("test-id-token",
                Instant.now(),
                Instant.now().plusSeconds(600),
                Map.of("sub", "user123", "email", "test@example.com")
        );
    }

    private OAuth2AccessToken mockAccessToken() {
        return new OAuth2AccessToken(
                OAuth2AccessToken.TokenType.BEARER,
                "token",
                Instant.now(),
                Instant.now().plusSeconds(600)
        );
    }
}