package com.tough.dartsapp.service;

import com.tough.dartsapp.messaging.MatchCompletionPublisher;
import com.tough.dartsapp.model.GameMode;
import com.tough.dartsapp.model.MatchState;
import com.tough.dartsapp.model.MatchStatus;
import com.tough.dartsapp.model.UserMatchState;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.messaging.simp.SimpMessagingTemplate;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class ScoreServiceTest {

    private ValueOperations<String, MatchState> valueOperations;
    private MatchCompletionPublisher matchCompletionPublisher;
    private ScoreService scoreService;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() {
        RedisTemplate<String, MatchState> redisTemplate = mock(RedisTemplate.class);
        valueOperations = mock(ValueOperations.class);
        when(redisTemplate.opsForValue()).thenReturn(valueOperations);
        matchCompletionPublisher = mock(MatchCompletionPublisher.class);
        scoreService = new ScoreService(mock(SimpMessagingTemplate.class), redisTemplate, matchCompletionPublisher);
    }

    @Test
    void updateLocalMatchStatePublishesWhenMatchIsCompleted() {
        MatchState matchState = match(MatchStatus.COMPLETED);
        when(valueOperations.get("match:match-123")).thenReturn(matchState);

        scoreService.updateLocalMatchState(matchState);

        verify(valueOperations).set("match:match-123", matchState);
        verify(matchCompletionPublisher).publishMatchComplete(matchState);
    }

    @Test
    void updateLocalMatchStateDoesNotPublishWhenMatchIsInProgress() {
        MatchState matchState = match(MatchStatus.IN_PROGRESS);
        when(valueOperations.get("match:match-123")).thenReturn(matchState);

        scoreService.updateLocalMatchState(matchState);

        verify(valueOperations).set("match:match-123", matchState);
        verifyNoInteractions(matchCompletionPublisher);
    }

    @Test
    void updateLocalMatchStateDoesNotPublishWhenMatchIsNotInRedis() {
        MatchState matchState = match(MatchStatus.COMPLETED);
        when(valueOperations.get("match:match-123")).thenReturn(null);

        scoreService.updateLocalMatchState(matchState);

        verify(valueOperations, never()).set(any(), any());
        verifyNoInteractions(matchCompletionPublisher);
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
