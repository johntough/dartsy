package com.tough.dartsapp.matchcompletion.messaging;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tough.dartsapp.matchcompletion.model.GameMode;
import com.tough.dartsapp.matchcompletion.model.MatchState;
import com.tough.dartsapp.matchcompletion.model.MatchStatus;
import com.tough.dartsapp.matchcompletion.service.MatchCompletionService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.converter.json.Jackson2ObjectMapperBuilder;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class MatchCompletionListenerTest {

    /**
     * Shaped like the JSON match-engine publishes, including the fields this service's model doesn't have
     * ("location", "scores"), which must be ignored rather than fail the message.
     */
    private static final String PRODUCER_MESSAGE = """
            {
              "matchId": "match-123",
              "matchStatus": "COMPLETED",
              "gameMode": "REMOTE",
              "initialStartingScore": 501,
              "totalLegs": 3,
              "currentLegStarterPlayerSubject": "initiator-sub",
              "currentTurnPlayerSubject": "challenged-sub",
              "initiatorUserMatchState": {
                "subject": "initiator-sub", "name": "Initiator", "location": "Leeds",
                "highestCheckout": 120, "bestLeg": 15, "oneHundredAndEightyCount": 1,
                "oneHundredAndFortyCount": 2, "oneHundredCount": 3, "legsWon": 2,
                "totalMatchScore": 1503, "totalMatchDartsThrown": 45,
                "scores": [{"userSubject": "initiator-sub", "roundIndex": 0, "roundScore": 60, "winningScore": false}]
              },
              "challengedUserMatchState": {
                "subject": "challenged-sub", "name": "Challenged", "location": "York",
                "highestCheckout": 80, "bestLeg": 18, "oneHundredAndEightyCount": 0,
                "oneHundredAndFortyCount": 1, "oneHundredCount": 4, "legsWon": 1,
                "totalMatchScore": 1300, "totalMatchDartsThrown": 48, "scores": []
              }
            }
            """;

    private MatchCompletionService matchCompletionService;
    private MatchCompletionListener listener;

    @BeforeEach
    void setUp() {
        matchCompletionService = mock(MatchCompletionService.class);
        // Same defaults as Spring Boot's auto-configured ObjectMapper (unknown properties ignored).
        ObjectMapper objectMapper = Jackson2ObjectMapperBuilder.json().build();
        listener = new MatchCompletionListener(matchCompletionService, objectMapper);
    }

    @Test
    void onMatchCompleteDeserialisesProducerMessageAndPersistsStats() throws Exception {
        listener.onMatchComplete(PRODUCER_MESSAGE);

        ArgumentCaptor<MatchState> captor = ArgumentCaptor.forClass(MatchState.class);
        verify(matchCompletionService).persistMatchStats(captor.capture());

        MatchState matchState = captor.getValue();
        assertThat(matchState.getMatchId()).isEqualTo("match-123");
        assertThat(matchState.getMatchStatus()).isEqualTo(MatchStatus.COMPLETED);
        assertThat(matchState.getGameMode()).isEqualTo(GameMode.REMOTE);
        assertThat(matchState.getInitialStartingScore()).isEqualTo(501);
        assertThat(matchState.getInitiatorUserMatchState().getSubject()).isEqualTo("initiator-sub");
        assertThat(matchState.getInitiatorUserMatchState().getLegsWon()).isEqualTo(2);
        assertThat(matchState.getInitiatorUserMatchState().getHighestCheckout()).isEqualTo(120);
        assertThat(matchState.getInitiatorUserMatchState().getTotalMatchDartsThrown()).isEqualTo(45);
        assertThat(matchState.getChallengedUserMatchState().getSubject()).isEqualTo("challenged-sub");
        assertThat(matchState.getChallengedUserMatchState().getBestLeg()).isEqualTo(18);
    }

    @Test
    void onMatchCompleteThrowsOnMalformedMessageSoItIsRetriedThenDeadLettered() {
        assertThatThrownBy(() -> listener.onMatchComplete("not json"))
                .isInstanceOf(JsonProcessingException.class);

        verifyNoInteractions(matchCompletionService);
    }

    @Test
    void onMatchCompletePropagatesPersistenceFailureSoMessageIsNotAcknowledged() {
        doThrow(new IllegalStateException("dynamodb unavailable"))
                .when(matchCompletionService).persistMatchStats(any());

        assertThatThrownBy(() -> listener.onMatchComplete(PRODUCER_MESSAGE))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("dynamodb unavailable");
    }
}
