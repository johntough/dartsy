package com.tough.dartsapp.security;

import com.tough.dartsapp.exception.InvalidMatchRequestException;
import com.tough.dartsapp.exception.MatchAccessDeniedException;
import com.tough.dartsapp.model.GameMode;
import com.tough.dartsapp.model.MatchState;
import com.tough.dartsapp.model.MatchStatus;
import com.tough.dartsapp.model.UserMatchState;
import com.tough.dartsapp.repository.MatchStateRepository;
import com.tough.dartsapp.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** The remote (STOMP) score update rule; the HTTP rules are covered by MatchAuthorizationIntegrationTest. */
class MatchAccessTest {

    private MatchStateRepository matchStateRepository;
    private MatchAccess matchAccess;

    @BeforeEach
    void setUp() {
        matchStateRepository = mock(MatchStateRepository.class);
        matchAccess = new MatchAccess(matchStateRepository, mock(UserRepository.class));
        when(matchStateRepository.findById("m1")).thenReturn(Optional.of(remoteMatch("m1")));
    }

    @Test
    void eitherParticipantCanSendARemoteUpdate() {
        assertThatCode(() -> matchAccess.checkRemoteUpdate("m1", "alice", remoteMatch("m1"))).doesNotThrowAnyException();
        assertThatCode(() -> matchAccess.checkRemoteUpdate("m1", "bob", remoteMatch("m1"))).doesNotThrowAnyException();
    }

    @Test
    void aNonParticipantCannotSendARemoteUpdate() {
        assertThatThrownBy(() -> matchAccess.checkRemoteUpdate("m1", "mallory", remoteMatch("m1")))
                .isInstanceOf(MatchAccessDeniedException.class);
    }

    @Test
    void aRemoteUpdateCannotTargetAnotherMatchThroughItsBody() {
        assertThatThrownBy(() -> matchAccess.checkRemoteUpdate("m1", "alice", remoteMatch("other-match")))
                .isInstanceOf(InvalidMatchRequestException.class);
    }

    @Test
    void aRemoteUpdateCannotChangeThePlayers() {
        MatchState update = remoteMatch("m1");
        update.getChallengedUserMatchState().setSubject("mallory");

        assertThatThrownBy(() -> matchAccess.checkRemoteUpdate("m1", "alice", update))
                .isInstanceOf(InvalidMatchRequestException.class);
    }

    private static MatchState remoteMatch(String matchId) {
        MatchState match = new MatchState();
        match.setMatchId(matchId);
        match.setGameMode(GameMode.REMOTE);
        match.setMatchStatus(MatchStatus.IN_PROGRESS);
        UserMatchState initiator = new UserMatchState();
        initiator.setSubject("alice");
        UserMatchState challenged = new UserMatchState();
        challenged.setSubject("bob");
        match.setInitiatorUserMatchState(initiator);
        match.setChallengedUserMatchState(challenged);
        return match;
    }
}
