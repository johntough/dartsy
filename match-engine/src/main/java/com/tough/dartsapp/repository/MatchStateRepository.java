package com.tough.dartsapp.repository;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tough.dartsapp.model.MatchState;
import com.tough.dartsapp.model.MatchStatus;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Repository;
import software.amazon.awssdk.enhanced.dynamodb.DynamoDbEnhancedClient;
import software.amazon.awssdk.enhanced.dynamodb.DynamoDbTable;
import software.amazon.awssdk.enhanced.dynamodb.Key;
import software.amazon.awssdk.enhanced.dynamodb.TableSchema;

import java.time.Clock;
import java.time.Duration;
import java.util.Optional;

/**
 * Stores in-progress matches in the "matches" table with a TTL. Each save pushes {@code expiresAt} forward, so a match
 * only expires once nobody has saved it for the configured period.
 */
@Repository
public class MatchStateRepository {

    private final DynamoDbTable<MatchRecord> table;
    private final ObjectMapper objectMapper;
    private final Clock clock;
    private final Duration activeTtl;
    private final Duration finishedTtl;

    public MatchStateRepository(DynamoDbEnhancedClient enhancedClient,
                                ObjectMapper objectMapper,
                                Clock clock,
                                @Value("${dynamodb.tables.matches}") String tableName,
                                @Value("${dynamodb.matches.active-ttl}") Duration activeTtl,
                                @Value("${dynamodb.matches.finished-ttl}") Duration finishedTtl) {
        this.table = enhancedClient.table(tableName, TableSchema.fromBean(MatchRecord.class));
        this.objectMapper = objectMapper;
        this.clock = clock;
        this.activeTtl = activeTtl;
        this.finishedTtl = finishedTtl;
    }

    /**
     * Returns empty if the match doesn't exist or has expired. DynamoDB deletes expired items in the background,
     * usually within a few days, and returns them until then, so expiry is checked here.
     */
    public Optional<MatchState> findById(String matchId) {
        MatchRecord record = table.getItem(request -> request
                .key(Key.builder().partitionValue(matchId).build())
                .consistentRead(true));

        if (record == null || isExpired(record)) {
            return Optional.empty();
        }

        try {
            return Optional.of(objectMapper.readValue(record.getState(), MatchState.class));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Stored state for match " + matchId + " could not be read", e);
        }
    }

    public void save(MatchState matchState) {
        MatchRecord record = new MatchRecord();
        record.setMatchId(matchState.getMatchId());
        record.setMatchStatus(matchState.getMatchStatus() == null ? null : matchState.getMatchStatus().name());
        record.setExpiresAt(clock.instant().plus(ttlFor(matchState.getMatchStatus())).getEpochSecond());

        try {
            record.setState(objectMapper.writeValueAsString(matchState));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Match " + matchState.getMatchId() + " could not be serialised", e);
        }

        table.putItem(record);
    }

    private Duration ttlFor(MatchStatus status) {
        return status == MatchStatus.COMPLETED || status == MatchStatus.ABANDONED ? finishedTtl : activeTtl;
    }

    private boolean isExpired(MatchRecord record) {
        return record.getExpiresAt() != null && record.getExpiresAt() <= clock.instant().getEpochSecond();
    }
}
