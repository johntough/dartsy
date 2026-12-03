package com.tough.dartsapp.repository;

import software.amazon.awssdk.enhanced.dynamodb.mapper.annotations.DynamoDbBean;
import software.amazon.awssdk.enhanced.dynamodb.mapper.annotations.DynamoDbPartitionKey;

/**
 * An item in the "matches" table. The match itself is stored as JSON in {@code state}: it is always read and written
 * whole, and keeping it opaque keeps DynamoDB mapping concerns off MatchState, which is also the WebSocket/REST payload.
 */
@DynamoDbBean
public class MatchRecord {

    private String matchId;
    private String matchStatus;
    private String state;
    private Long expiresAt;

    @DynamoDbPartitionKey
    public String getMatchId() {
        return matchId;
    }

    public void setMatchId(String matchId) {
        this.matchId = matchId;
    }

    /** Copied from the state for filtering and debugging. */
    public String getMatchStatus() {
        return matchStatus;
    }

    public void setMatchStatus(String matchStatus) {
        this.matchStatus = matchStatus;
    }

    public String getState() {
        return state;
    }

    public void setState(String state) {
        this.state = state;
    }

    /** Epoch seconds. The table's TTL attribute: DynamoDB deletes the item some time after this passes. */
    public Long getExpiresAt() {
        return expiresAt;
    }

    public void setExpiresAt(Long expiresAt) {
        this.expiresAt = expiresAt;
    }
}
