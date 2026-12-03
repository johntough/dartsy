package com.tough.dartsapp.authentication.controller.integration;

import com.tough.dartsapp.authentication.config.SecurityConfig;
import com.tough.dartsapp.authentication.controller.AuthController;
import com.tough.dartsapp.authentication.exception.UserNotFoundException;
import com.tough.dartsapp.authentication.model.User;
import com.tough.dartsapp.authentication.oauth2.CustomOidcUserService;
import com.tough.dartsapp.authentication.service.AuthService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = AuthController.class)
@Import(SecurityConfig.class)
public class AuthControllerIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    AuthService authService;

    @MockitoBean
    CustomOidcUserService customOidcUserService;

    @MockitoBean
    ClientRegistrationRepository clientRegistrationRepository;

    @Test
    void testAuthStatusSuccess() throws Exception {
        when(authService.getAuthenticatedUserDetails(anyString()))
                .thenReturn(new User());

        mockMvc.perform(get("/auth/status")
                .with(oidcLogin().idToken(token -> token.subject("test-user-sub")))
                .accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isOk());
    }

    @Test
    void testAuthStatusFailureNoUser404() throws Exception {

        doThrow(new UserNotFoundException("User not found"))
                .when(authService)
                .getAuthenticatedUserDetails(anyString());

        mockMvc.perform(get("/auth/status")
                .with(oidcLogin().idToken(token -> token.subject("test-user-sub"))))
                .andExpect(status().isNotFound());
    }

    @Test
    void testAuthStatusUnauthenticated401() throws Exception {
        mockMvc.perform(get("/auth/status"))
                .andExpect(status().isUnauthorized());
    }
}
