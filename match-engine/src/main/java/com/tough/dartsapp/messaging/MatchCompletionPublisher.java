package com.tough.dartsapp.messaging;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tough.dartsapp.model.MatchState;
import io.awspring.cloud.sqs.operations.SqsTemplate;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * Publishes completed matches to the match completion SQS FIFO queue.
 */
@Service
public class MatchCompletionPublisher {

    /**
     * Every message shares one group so match-completion-service processes them strictly one at a time.
     * Persisting stats is a read-modify-write on the user document, so processing two matches for the same
     * user in parallel (e.g. when draining a backlog) could lose an update.
     */
    static final String MESSAGE_GROUP_ID = "match-completion";

    private static final Logger LOGGER = LoggerFactory.getLogger(MatchCompletionPublisher.class);

    private final SqsTemplate sqsTemplate;
    private final ObjectMapper objectMapper;
    private final String queueName;

    @Autowired
    public MatchCompletionPublisher(SqsTemplate sqsTemplate,
                                    ObjectMapper objectMapper,
                                    @Value("${messaging.match-completion.queue-name}") String queueName) {
        this.sqsTemplate = sqsTemplate;
        this.objectMapper = objectMapper;
        this.queueName = queueName;
    }

    public void publishMatchComplete(MatchState completedMatchState) {
        String matchId = completedMatchState.getMatchId();
        try {
            String json = objectMapper.writeValueAsString(completedMatchState);
            sqsTemplate.send(to -> to
                    .queue(queueName)
                    .payload(json)
                    .messageGroupId(MESSAGE_GROUP_ID)
                    // A repeat publish of the same match within SQS's 5 minute window is dropped.
                    .messageDeduplicationId(matchId));
            LOGGER.info("Match complete message sent to {} for matchId: {}", queueName, matchId);
        } catch (JsonProcessingException e) {
            LOGGER.error("Error converting MatchState to JSON for matchId {}: {}", matchId, e.getMessage());
        } catch (RuntimeException e) {
            // Match state is already saved in Redis; don't fail the score update because the queue is unavailable.
            LOGGER.error("Failed to send match complete message to {} for matchId {}", queueName, matchId, e);
        }
    }
}
