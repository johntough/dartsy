package com.tough.dartsapp.matchcompletion.messaging;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tough.dartsapp.matchcompletion.model.MatchState;
import com.tough.dartsapp.matchcompletion.service.MatchCompletionService;
import io.awspring.cloud.sqs.annotation.SqsListener;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

/**
 * Consumes completed matches from the match completion SQS FIFO queue.
 *
 * <p>The message is deleted from the queue only when this method returns normally. If it throws, the message
 * becomes visible again after the queue's visibility timeout and is retried; after the queue's maxReceiveCount
 * it is moved to the dead-letter queue.
 */
@Service
public class MatchCompletionListener {

    private static final Logger LOGGER = LoggerFactory.getLogger(MatchCompletionListener.class);

    private final MatchCompletionService matchCompletionService;
    private final ObjectMapper objectMapper;

    @Autowired
    public MatchCompletionListener(MatchCompletionService matchCompletionService, ObjectMapper objectMapper) {
        this.matchCompletionService = matchCompletionService;
        this.objectMapper = objectMapper;
    }

    @SqsListener("${messaging.match-completion.queue-name}")
    public void onMatchComplete(String message) throws JsonProcessingException {
        // Deserialised here rather than by the framework so we always map to our own MatchState,
        // whatever the producer's class is called.
        MatchState matchState = objectMapper.readValue(message, MatchState.class);
        LOGGER.info("Received match complete message for matchId: {}", matchState.getMatchId());
        matchCompletionService.persistMatchStats(matchState);
    }
}
