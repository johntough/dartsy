package com.tough.dartsapp.service;

import com.tough.dartsapp.messaging.MatchCompletionPublisher;
import com.tough.dartsapp.model.GameMode;
import com.tough.dartsapp.model.MatchState;
import com.tough.dartsapp.model.MatchStatus;
import com.tough.dartsapp.model.UserMatchState;
import com.tough.dartsapp.repository.MatchStateRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.messaging.simp.SimpMessagingTemplate;

import java.util.Optional;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class ScoreServiceTest {

    private MatchStateRepository matchStateRepository;
    private MatchCompletionPublisher matchCompletionPublisher;
    private ScoreService scoreService;

    @BeforeEach
    void setUp() {
        matchStateRepository = mock(MatchStateRepository.class);
        matchCompletionPublisher = mock(MatchCompletionPublisher.class);
        scoreService = new ScoreService(mock(SimpMessagingTemplate.class), matchStateRepository, matchCompletionPublisher);
    }

    @Test
    void updateLocalMatchStatePublishesWhenMatchIsCompleted() {
        MatchState matchState = match(MatchStatus.COMPLETED);
        when(matchStateRepository.findById("match-123")).thenReturn(Optional.of(matchState));

        scoreService.updateLocalMatchState(matchState);

        verify(matchStateRepository).save(matchState);
        verify(matchCompletionPublisher).publishMatchComplete(matchState);
    }

    @Test
    void updateLocalMatchStateDoesNotPublishWhenMatchIsInProgress() {
        MatchState matchState = match(MatchStatus.IN_PROGRESS);
        when(matchStateRepository.findById("match-123")).thenReturn(Optional.of(matchState));

        scoreService.updateLocalMatchState(matchState);

        verify(matchStateRepository).save(matchState);
        verifyNoInteractions(matchCompletionPublisher);
    }

    @Test
    void updateLocalMatchStateDoesNotPublishWhenMatchIsNotStored() {
        MatchState matchState = match(MatchStatus.COMPLETED);
        when(matchStateRepository.findById("match-123")).thenReturn(Optional.empty());

        scoreService.updateLocalMatchState(matchState);

        verify(matchStateRepository, never()).save(any());
        verifyNoInteractions(matchCompletionPublisher);
    }

    @Test
    void updateRemoteMatchStateSavesWhenMatchIsStored() {
        MatchState matchState = match(MatchStatus.IN_PROGRESS);
        when(matchStateRepository.findById("match-123")).thenReturn(Optional.of(matchState));

        scoreService.updateRemoteMatchState(matchState);

        verify(matchStateRepository).save(matchState);
    }

    @Test
    void updateRemoteMatchStateIgnoresUnknownMatch() {
        MatchState matchState = match(MatchStatus.IN_PROGRESS);
        when(matchStateRepository.findById("match-123")).thenReturn(Optional.empty());

        scoreService.updateRemoteMatchState(matchState);

        verify(matchStateRepository, never()).save(any());
    }

    private static MatchState match(MatchStatus status) {
        UserMatchState initiator = new UserMatchState();
        initiator.setSubject("initiator-sub");
        UserMatchState challenged = new UserMatchState();
        challenged.setSubject("challenged-sub");

        MatchState matchState = new MatchState();
        matchState.setMatchId("match-123");
        matchState.setMatchStatus(status);
        matchState.setGameMode(GameMode.LOCAL);
        matchState.setInitiatorUserMatchState(initiator);
        matchState.setChallengedUserMatchState(challenged);
        return matchState;
    }
}
