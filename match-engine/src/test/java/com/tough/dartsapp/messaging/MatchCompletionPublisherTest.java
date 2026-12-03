package com.tough.dartsapp.messaging;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tough.dartsapp.model.GameMode;
import com.tough.dartsapp.model.MatchState;
import com.tough.dartsapp.model.MatchStatus;
import com.tough.dartsapp.model.UserMatchState;
import io.awspring.cloud.sqs.operations.SqsSendOptions;
import io.awspring.cloud.sqs.operations.SqsTemplate;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.converter.json.Jackson2ObjectMapperBuilder;

import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class MatchCompletionPublisherTest {

    private static final String QUEUE_NAME = "match-completion-queue.fifo";

    private SqsTemplate sqsTemplate;
    private final ObjectMapper objectMapper = Jackson2ObjectMapperBuilder.json().build();
    private MatchCompletionPublisher publisher;

    @BeforeEach
    void setUp() {
        sqsTemplate = mock(SqsTemplate.class);
        publisher = new MatchCompletionPublisher(sqsTemplate, objectMapper, QUEUE_NAME);
    }

    @Test
    @SuppressWarnings("unchecked")
    void publishMatchCompleteSendsMatchStateToFifoQueueWithSharedGroupAndMatchIdDeduplication() throws Exception {
        MatchState matchState = completedMatch("match-123");

        publisher.publishMatchComplete(matchState);

        ArgumentCaptor<Consumer<SqsSendOptions<Object>>> captor = ArgumentCaptor.forClass(Consumer.class);
        verify(sqsTemplate).send(captor.capture());

        SqsSendOptions<Object> options = mock(SqsSendOptions.class, RETURNS_SELF);
        captor.getValue().accept(options);

        verify(options).queue(QUEUE_NAME);
        verify(options).messageGroupId(MatchCompletionPublisher.MESSAGE_GROUP_ID);
        verify(options).messageDeduplicationId("match-123");

        ArgumentCaptor<Object> payload = ArgumentCaptor.forClass(Object.class);
        verify(options).payload(payload.capture());
        assertThat(payload.getValue()).isInstanceOf(String.class);

        JsonNode json = objectMapper.readTree((String) payload.getValue());
        assertThat(json.get("matchId").asText()).isEqualTo("match-123");
        assertThat(json.get("matchStatus").asText()).isEqualTo("COMPLETED");
        assertThat(json.get("gameMode").asText()).isEqualTo("LOCAL");
        assertThat(json.get("initialStartingScore").asInt()).isEqualTo(501);
        assertThat(json.at("/initiatorUserMatchState/subject").asText()).isEqualTo("initiator-sub");
        assertThat(json.at("/initiatorUserMatchState/legsWon").asInt()).isEqualTo(2);
        assertThat(json.at("/challengedUserMatchState/subject").asText()).isEqualTo("challenged-sub");
    }

    @Test
    void everyMatchUsesTheSameMessageGroup() {
        assertThat(MatchCompletionPublisher.MESSAGE_GROUP_ID).isEqualTo("match-completion");
    }

    @Test
    @SuppressWarnings("unchecked")
    void publishMatchCompleteDoesNotThrowWhenSqsIsUnavailable() {
        when(sqsTemplate.send(any(Consumer.class))).thenThrow(new RuntimeException("queue unavailable"));

        assertThatCode(() -> publisher.publishMatchComplete(completedMatch("match-123")))
                .doesNotThrowAnyException();
    }

    private static MatchState completedMatch(String matchId) {
        UserMatchState initiator = new UserMatchState();
        initiator.setSubject("initiator-sub");
        initiator.setLegsWon(2);
        UserMatchState challenged = new UserMatchState();
        challenged.setSubject("challenged-sub");
        challenged.setLegsWon(1);

        MatchState matchState = new MatchState();
        matchState.setMatchId(matchId);
        matchState.setMatchStatus(MatchStatus.COMPLETED);
        matchState.setGameMode(GameMode.LOCAL);
        matchState.setInitialStartingScore(501);
        matchState.setInitiatorUserMatchState(initiator);
        matchState.setChallengedUserMatchState(challenged);
        return matchState;
    }
}
