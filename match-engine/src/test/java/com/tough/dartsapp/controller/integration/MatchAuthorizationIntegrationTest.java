package com.tough.dartsapp.controller.integration;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.tough.dartsapp.config.SecurityConfig;
import com.tough.dartsapp.controller.MatchController;
import com.tough.dartsapp.controller.MatchRequestController;
import com.tough.dartsapp.controller.ScoreController;
import com.tough.dartsapp.model.*;
import com.tough.dartsapp.repository.MatchStateRepository;
import com.tough.dartsapp.repository.UserRepository;
import com.tough.dartsapp.security.MatchAccess;
import com.tough.dartsapp.service.MatchRequestService;
import com.tough.dartsapp.service.MatchService;
import com.tough.dartsapp.service.ScoreService;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * One test per rule in the spec's Match authorization table, with the real security filter chain and MatchAccess.
 * Services and repositories are mocked.
 */
@WebMvcTest({MatchController.class, ScoreController.class, MatchRequestController.class})
@Import({SecurityConfig.class, MatchAccess.class})
@TestPropertySource(properties = {
        "COGNITO_USER_POOL_ID=eu-west-2_test",
        "COGNITO_APP_CLIENT_ID=test-client",
        "COGNITO_DOMAIN=auth.example.test"
})
public class MatchAuthorizationIntegrationTest {

    private static final String ALICE = "alice";
    private static final String BOB = "bob";
    private static final String MALLORY = "mallory";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @MockitoBean
    private MatchStateRepository matchStateRepository;

    @MockitoBean
    private UserRepository userRepository;

    @MockitoBean
    private MatchService matchService;

    @MockitoBean
    private ScoreService scoreService;

    @MockitoBean
    private MatchRequestService matchRequestService;

    // --- authentication and CORS ---

    @Test
    void matchRoutesNeedAToken() throws Exception {
        mockMvc.perform(get("/match/restore/m1")).andExpect(status().isUnauthorized());
        mockMvc.perform(post("/match/local/configure").contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/matchRequest/m1/accept")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/sse/subscribe")).andExpect(status().isUnauthorized());
    }

    @Test
    void corsPreflightIsAllowedWithoutCredentials() throws Exception {
        mockMvc.perform(options("/match/restore/m1")
                        .header(HttpHeaders.ORIGIN, "http://localhost:3000")
                        .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "GET")
                        .header(HttpHeaders.ACCESS_CONTROL_REQUEST_HEADERS, "authorization"))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, "http://localhost:3000"))
                .andExpect(header().doesNotExist(HttpHeaders.ACCESS_CONTROL_ALLOW_CREDENTIALS));
    }

    @Test
    void corsPreflightFromAnotherOriginIsRejected() throws Exception {
        mockMvc.perform(options("/match/restore/m1")
                        .header(HttpHeaders.ORIGIN, "https://evil.example")
                        .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "GET"))
                .andExpect(status().isForbidden());
    }

    // --- configure ---

    @Test
    void localConfigureTakesTheInitiatorFromTheToken() throws Exception {
        when(matchService.configureLocalMatch(any())).thenReturn("m1");

        MatchConfigRequest request = new MatchConfigRequest();
        request.setInitiatorUserSubject(MALLORY);
        request.setChallengedUserSubject("user2_subject");
        request.setGameMode(GameMode.LOCAL);

        mockMvc.perform(post("/match/local/configure").with(caller(ALICE))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isCreated());

        ArgumentCaptor<MatchConfigRequest> captor = ArgumentCaptor.forClass(MatchConfigRequest.class);
        verify(matchService).configureLocalMatch(captor.capture());
        assertThat(captor.getValue().getInitiatorUserSubject()).isEqualTo(ALICE);
    }

    @Test
    void remoteConfigureTakesTheInitiatorFromTheToken() throws Exception {
        when(userRepository.findById(BOB)).thenReturn(Optional.of(new User()));
        when(matchService.configureRemoteMatch(any())).thenReturn("m1");

        mockMvc.perform(post("/match/remote/configure").with(caller(ALICE))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(remoteConfig(MALLORY, BOB))))
                .andExpect(status().isCreated());

        ArgumentCaptor<MatchConfigRequest> captor = ArgumentCaptor.forClass(MatchConfigRequest.class);
        verify(matchService).configureRemoteMatch(captor.capture());
        assertThat(captor.getValue().getInitiatorUserSubject()).isEqualTo(ALICE);
    }

    @Test
    void remoteConfigureRejectsChallengingYourself() throws Exception {
        when(userRepository.findById(ALICE)).thenReturn(Optional.of(new User()));

        mockMvc.perform(post("/match/remote/configure").with(caller(ALICE))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(remoteConfig(ALICE, ALICE))))
                .andExpect(status().isBadRequest());

        verify(matchService, never()).configureRemoteMatch(any());
    }

    @Test
    void remoteConfigureRejectsAnUnknownOpponent() throws Exception {
        when(userRepository.findById("nobody")).thenReturn(Optional.empty());

        mockMvc.perform(post("/match/remote/configure").with(caller(ALICE))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(remoteConfig(ALICE, "nobody"))))
                .andExpect(status().isBadRequest());

        verify(matchService, never()).configureRemoteMatch(any());
    }

    // --- restore ---

    @Test
    void restoreReturnsTheMatchToAParticipant() throws Exception {
        stored(remoteMatch("m1", MatchStatus.IN_PROGRESS));

        mockMvc.perform(get("/match/restore/m1").with(caller(ALICE))).andExpect(status().isOk());
        mockMvc.perform(get("/match/restore/m1").with(caller(BOB))).andExpect(status().isOk());
    }

    @Test
    void restoreIsForbiddenToANonParticipant() throws Exception {
        stored(remoteMatch("m1", MatchStatus.IN_PROGRESS));

        mockMvc.perform(get("/match/restore/m1").with(caller(MALLORY))).andExpect(status().isForbidden());
    }

    @Test
    void theSecondPlayerOfALocalMatchIsNotAParticipant() throws Exception {
        MatchState match = localMatch("m1");
        match.getChallengedUserMatchState().setSubject(MALLORY);
        stored(match);

        mockMvc.perform(get("/match/restore/m1").with(caller(MALLORY))).andExpect(status().isForbidden());
    }

    @Test
    void anUnknownMatchIs404() throws Exception {
        when(matchStateRepository.findById("missing")).thenReturn(Optional.empty());

        mockMvc.perform(get("/match/restore/missing").with(caller(ALICE))).andExpect(status().isNotFound());
        mockMvc.perform(put("/match/local/missing/updateState").with(caller(ALICE))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(localMatch("missing"))))
                .andExpect(status().isNotFound());
        mockMvc.perform(post("/matchRequest/missing/accept").with(caller(BOB))).andExpect(status().isNotFound());
    }

    // --- local updates ---

    @Test
    void theInitiatorCanUpdateTheirLocalMatch() throws Exception {
        stored(localMatch("m1"));

        mockMvc.perform(put("/match/local/m1/updateState").with(caller(ALICE))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(localMatch("m1"))))
                .andExpect(status().isNoContent());

        verify(scoreService).updateLocalMatchState(any());
    }

    @Test
    void localUpdateIsForbiddenToANonParticipant() throws Exception {
        stored(localMatch("m1"));

        mockMvc.perform(put("/match/local/m1/updateState").with(caller(MALLORY))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(localMatch("m1"))))
                .andExpect(status().isForbidden());

        verifyNoInteractions(scoreService);
    }

    @Test
    void localUpdateIsForbiddenOnARemoteMatch() throws Exception {
        stored(remoteMatch("m1", MatchStatus.IN_PROGRESS));

        mockMvc.perform(put("/match/local/m1/updateState").with(caller(ALICE))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(remoteMatch("m1", MatchStatus.IN_PROGRESS))))
                .andExpect(status().isForbidden());

        verifyNoInteractions(scoreService);
    }

    @Test
    void localUpdateCannotChangeThePlayers() throws Exception {
        stored(localMatch("m1"));
        MatchState update = localMatch("m1");
        update.getInitiatorUserMatchState().setSubject(MALLORY);

        mockMvc.perform(put("/match/local/m1/updateState").with(caller(ALICE))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(update)))
                .andExpect(status().isBadRequest());

        verifyNoInteractions(scoreService);
    }

    @Test
    void localUpdateCannotTargetAnotherMatch() throws Exception {
        stored(localMatch("m1"));

        mockMvc.perform(put("/match/local/m1/updateState").with(caller(ALICE))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(localMatch("someone-elses-match"))))
                .andExpect(status().isBadRequest());

        verifyNoInteractions(scoreService);
    }

    // --- accept and reject ---

    @Test
    void theChallengedUserCanAcceptOrReject() throws Exception {
        stored(remoteMatch("m1", MatchStatus.REQUESTED));

        mockMvc.perform(post("/matchRequest/m1/accept").with(caller(BOB))).andExpect(status().isOk());
        mockMvc.perform(post("/matchRequest/m1/reject").with(caller(BOB))).andExpect(status().isOk());

        verify(matchRequestService).acceptMatchRequest(any());
        verify(matchRequestService).rejectMatchRequest(any());
    }

    @Test
    void onlyTheChallengedUserCanAcceptOrReject() throws Exception {
        stored(remoteMatch("m1", MatchStatus.REQUESTED));

        for (String caller : new String[]{ALICE, MALLORY}) {
            mockMvc.perform(post("/matchRequest/m1/accept").with(caller(caller))).andExpect(status().isForbidden());
            mockMvc.perform(post("/matchRequest/m1/reject").with(caller(caller))).andExpect(status().isForbidden());
        }

        verifyNoInteractions(matchRequestService);
    }

    @Test
    void aRequestCanOnlyBeAnsweredWhileRequested() throws Exception {
        stored(remoteMatch("m1", MatchStatus.IN_PROGRESS));

        mockMvc.perform(post("/matchRequest/m1/accept").with(caller(BOB))).andExpect(status().isForbidden());
        mockMvc.perform(post("/matchRequest/m1/reject").with(caller(BOB))).andExpect(status().isForbidden());

        verifyNoInteractions(matchRequestService);
    }

    // --- SSE ---

    @Test
    void sseSubscribesTheTokensUser() throws Exception {
        mockMvc.perform(get("/sse/subscribe").with(caller(ALICE)));

        verify(matchRequestService).subscribe(ALICE);
    }

    // --- helpers ---

    private static org.springframework.test.web.servlet.request.RequestPostProcessor caller(String subject) {
        return jwt().jwt(j -> j.subject(subject));
    }

    private void stored(MatchState match) {
        when(matchStateRepository.findById(match.getMatchId())).thenReturn(Optional.of(match));
    }

    private static MatchConfigRequest remoteConfig(String initiator, String challenged) {
        MatchConfigRequest request = new MatchConfigRequest();
        request.setInitiatorUserSubject(initiator);
        request.setChallengedUserSubject(challenged);
        request.setGameMode(GameMode.REMOTE);
        return request;
    }

    static MatchState remoteMatch(String matchId, MatchStatus status) {
        return match(matchId, GameMode.REMOTE, status, BOB);
    }

    static MatchState localMatch(String matchId) {
        return match(matchId, GameMode.LOCAL, MatchStatus.IN_PROGRESS, "user2_subject");
    }

    private static MatchState match(String matchId, GameMode mode, MatchStatus status, String challenged) {
        MatchState match = new MatchState();
        match.setMatchId(matchId);
        match.setGameMode(mode);
        match.setMatchStatus(status);
        UserMatchState initiator = new UserMatchState();
        initiator.setSubject(ALICE);
        UserMatchState challengedUser = new UserMatchState();
        challengedUser.setSubject(challenged);
        match.setInitiatorUserMatchState(initiator);
        match.setChallengedUserMatchState(challengedUser);
        return match;
    }
}
