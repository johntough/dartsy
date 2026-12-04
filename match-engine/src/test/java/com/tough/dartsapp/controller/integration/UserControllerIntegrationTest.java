package com.tough.dartsapp.controller.integration;

import com.tough.dartsapp.client.CognitoUserInfoClient;
import com.tough.dartsapp.config.SecurityConfig;
import com.tough.dartsapp.controller.UserController;
import com.tough.dartsapp.model.LifetimeStats;
import com.tough.dartsapp.model.User;
import com.tough.dartsapp.model.UserInfo;
import com.tough.dartsapp.repository.UserRepository;
import com.tough.dartsapp.service.UserService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.client.RestClient;

import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Runs the real security filter chain, UserService and CognitoUserInfoClient; only DynamoDB is mocked and Cognito's
 * userInfo endpoint is stubbed.
 */
@WebMvcTest(UserController.class)
@Import({SecurityConfig.class, UserService.class, UserControllerIntegrationTest.UserInfoStub.class})
@TestPropertySource(properties = {
        "COGNITO_USER_POOL_ID=eu-west-2_test",
        "COGNITO_APP_CLIENT_ID=test-client",
        "COGNITO_DOMAIN=auth.example.test"
})
public class UserControllerIntegrationTest {

    private static final String USER_INFO_URI = "https://auth.example.test/oauth2/userInfo";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private MockRestServiceServer userInfoServer;

    @MockitoBean
    private UserRepository userRepository;

    @TestConfiguration
    static class UserInfoStub {
        @Bean
        RestClient.Builder restClientBuilder() {
            return RestClient.builder();
        }

        @Bean
        MockRestServiceServer userInfoServer(RestClient.Builder restClientBuilder) {
            return MockRestServiceServer.bindTo(restClientBuilder).build();
        }

        /** Built after the server is bound to the builder, so its RestClient uses the stub. */
        @Bean
        CognitoUserInfoClient cognitoUserInfoClient(RestClient.Builder restClientBuilder,
                                                    MockRestServiceServer userInfoServer,
                                                    @Value("${cognito.user-info-uri}") String userInfoUri) {
            return new CognitoUserInfoClient(restClientBuilder, userInfoUri);
        }
    }

    @BeforeEach
    void resetStub() {
        userInfoServer.reset();
    }

    @Test
    void everyUserRouteNeedsAToken() throws Exception {
        mockMvc.perform(get("/user/me")).andExpect(status().isUnauthorized());
        mockMvc.perform(put("/user/me")).andExpect(status().isUnauthorized());
        mockMvc.perform(put("/user/me/profile").contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/user/me/lifetimeStats")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/remote/users")).andExpect(status().isUnauthorized());
        verifyNoInteractions(userRepository);
    }

    @Test
    void getMeReturns404BeforeRegistrationAndNeverCreates() throws Exception {
        when(userRepository.findById("user-a")).thenReturn(Optional.empty());

        mockMvc.perform(get("/user/me").with(jwt().jwt(j -> j.subject("user-a"))))
                .andExpect(status().isNotFound());

        verify(userRepository, never()).create(any());
        verify(userRepository, never()).save(any());
    }

    @Test
    void getMeReturnsTheStoredUser() throws Exception {
        when(userRepository.findById("user-a")).thenReturn(Optional.of(user("user-a", "Alice")));

        mockMvc.perform(get("/user/me").with(jwt().jwt(j -> j.subject("user-a"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.idpSubject").value("user-a"))
                .andExpect(jsonPath("$.name").value("Alice"))
                .andExpect(jsonPath("$.email").value("user-a@example.com"))
                .andExpect(jsonPath("$.version").doesNotExist());
    }

    @Test
    void putMeCreatesOnTheFirstCallAndReturnsTheSameUserOnTheSecond() throws Exception {
        AtomicReference<User> stored = new AtomicReference<>();
        when(userRepository.findById("user-a")).thenAnswer(invocation -> Optional.ofNullable(stored.get()));
        when(userRepository.create(any())).thenAnswer(invocation -> {
            stored.set(invocation.getArgument(0));
            return true;
        });

        userInfoServer.expect(requestTo(USER_INFO_URI))
                .andExpect(header("Authorization", "Bearer token-a"))
                .andRespond(withSuccess("{\"sub\":\"user-a\",\"email\":\"alice@example.com\",\"name\":\"Alice\",\"email_verified\":\"true\"}",
                        MediaType.APPLICATION_JSON));

        for (int call = 0; call < 2; call++) {
            mockMvc.perform(put("/user/me").with(jwt().jwt(j -> j.subject("user-a").tokenValue("token-a"))))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.idpSubject").value("user-a"))
                    .andExpect(jsonPath("$.name").value("Alice"))
                    .andExpect(jsonPath("$.email").value("alice@example.com"))
                    .andExpect(jsonPath("$.roles[0]").value("ROLE_USER"));
        }

        userInfoServer.verify(); // called exactly once
        verify(userRepository, times(1)).create(any());
    }

    @Test
    void putProfileChangesOnlyNameAndLocationOfTheTokensUser() throws Exception {
        User existing = user("user-a", "Alice");
        existing.setRoles(List.of("ROLE_USER"));
        when(userRepository.findById("user-a")).thenReturn(Optional.of(existing));

        mockMvc.perform(put("/user/me/profile")
                        .with(jwt().jwt(j -> j.subject("user-a")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"New Name\",\"location\":\"GB\",\"idpSubject\":\"user-b\",\"email\":\"x@example.com\",\"roles\":[\"ROLE_ADMIN\"]}"))
                .andExpect(status().isNoContent());

        ArgumentCaptor<User> saved = ArgumentCaptor.forClass(User.class);
        verify(userRepository).save(saved.capture());
        assertThat(saved.getValue().getIdpSubject()).isEqualTo("user-a");
        assertThat(saved.getValue().getName()).isEqualTo("New Name");
        assertThat(saved.getValue().getLocation()).isEqualTo("GB");
        assertThat(saved.getValue().getEmail()).isEqualTo("user-a@example.com");
        assertThat(saved.getValue().getRoles()).containsExactly("ROLE_USER");
        verify(userRepository, never()).findById("user-b");
    }

    @Test
    void putProfileReturns404ForAnUnregisteredUser() throws Exception {
        when(userRepository.findById("user-a")).thenReturn(Optional.empty());

        mockMvc.perform(put("/user/me/profile")
                        .with(jwt().jwt(j -> j.subject("user-a")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"New Name\",\"location\":\"GB\"}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void lifetimeStatsAreTheTokensUsers() throws Exception {
        LifetimeStats lifetimeStats = new LifetimeStats();
        lifetimeStats.setGamesPlayed(1);
        lifetimeStats.setGamesWon(1);
        lifetimeStats.setBestLeg(11);
        lifetimeStats.setHighestCheckout(100);
        lifetimeStats.setTotalScore(501);
        lifetimeStats.setNumberOfDartsThrown(11);
        lifetimeStats.setOneHundredEightyScores(0);
        lifetimeStats.setOneHundredFortyPlusScores(1);
        lifetimeStats.setOneHundredPlusScores(2);
        User user = user("user-a", "Alice");
        user.setLifetimeStats(lifetimeStats);
        when(userRepository.findById("user-a")).thenReturn(Optional.of(user));

        mockMvc.perform(get("/user/me/lifetimeStats").with(jwt().jwt(j -> j.subject("user-a"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.gamesPlayed").value(1))
                .andExpect(jsonPath("$.gamesWon").value(1))
                .andExpect(jsonPath("$.bestLeg").value(11))
                .andExpect(jsonPath("$.highestCheckout").value(100))
                .andExpect(jsonPath("$.totalScore").value(501))
                .andExpect(jsonPath("$.numberOfDartsThrown").value(11))
                .andExpect(jsonPath("$.oneHundredEightyScores").value(0))
                .andExpect(jsonPath("$.oneHundredFortyPlusScores").value(1))
                .andExpect(jsonPath("$.oneHundredPlusScores").value(2));
    }

    @Test
    void remoteUsersExcludeTheCaller() throws Exception {
        when(userRepository.findAllExcept("user-a"))
                .thenReturn(List.of(new UserInfo("user-b", "Bob", "bob@example.com", "GB")));

        mockMvc.perform(get("/remote/users").with(jwt().jwt(j -> j.subject("user-a"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].idpSubject").value("user-b"));

        verify(userRepository).findAllExcept("user-a");
    }

    private static User user(String idpSubject, String name) {
        User user = new User();
        user.setIdpSubject(idpSubject);
        user.setName(name);
        user.setEmail(idpSubject + "@example.com");
        user.setVersion(3L);
        return user;
    }
}
