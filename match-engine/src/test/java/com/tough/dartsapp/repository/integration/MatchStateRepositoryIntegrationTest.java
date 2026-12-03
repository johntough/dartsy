package com.tough.dartsapp.repository.integration;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.tough.dartsapp.model.GameMode;
import com.tough.dartsapp.model.MatchState;
import com.tough.dartsapp.model.MatchStatus;
import com.tough.dartsapp.model.ScoreEntry;
import com.tough.dartsapp.model.UserMatchState;
import com.tough.dartsapp.repository.MatchStateRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.converter.json.Jackson2ObjectMapperBuilder;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class MatchStateRepositoryIntegrationTest {

    private static final Instant NOW = Instant.parse("2026-12-03T12:00:00Z");
    private static final Duration ACTIVE_TTL = Duration.ofHours(24);
    private static final Duration FINISHED_TTL = Duration.ofHours(1);

    private final ObjectMapper objectMapper = Jackson2ObjectMapperBuilder.json().build();
    private String tableName;

    @BeforeEach
    void setUp() {
        tableName = DynamoDbLocal.createTable("matches", "matchId");
    }

    @Test
    void saveAndFindByIdRoundTripsTheMatchState() {
        MatchState matchState = match("match-1", MatchStatus.IN_PROGRESS);
        matchState.getInitiatorUserMatchState().getScores().add(new ScoreEntry("initiator-sub", 60, false));

        repositoryAt(NOW).save(matchState);

        MatchState loaded = repositoryAt(NOW).findById("match-1").orElseThrow();
        assertThat(loaded).usingRecursiveComparison().isEqualTo(matchState);
    }

    @Test
    void activeMatchExpiresAfterTheActiveTtl() {
        repositoryAt(NOW).save(match("match-1", MatchStatus.IN_PROGRESS));

        assertThat(storedItem("match-1").get("expiresAt").n())
                .isEqualTo(String.valueOf(NOW.plus(ACTIVE_TTL).getEpochSecond()));
        assertThat(storedItem("match-1").get("matchStatus").s()).isEqualTo("IN_PROGRESS");
    }

    @Test
    void finishedMatchExpiresAfterTheFinishedTtl() {
        repositoryAt(NOW).save(match("match-1", MatchStatus.COMPLETED));
        repositoryAt(NOW).save(match("match-2", MatchStatus.ABANDONED));

        String finishedExpiry = String.valueOf(NOW.plus(FINISHED_TTL).getEpochSecond());
        assertThat(storedItem("match-1").get("expiresAt").n()).isEqualTo(finishedExpiry);
        assertThat(storedItem("match-2").get("expiresAt").n()).isEqualTo(finishedExpiry);
    }

    @Test
    void eachSavePushesTheExpiryForward() {
        repositoryAt(NOW).save(match("match-1", MatchStatus.IN_PROGRESS));
        Instant later = NOW.plus(Duration.ofHours(20));
        repositoryAt(later).save(match("match-1", MatchStatus.IN_PROGRESS));

        assertThat(storedItem("match-1").get("expiresAt").n())
                .isEqualTo(String.valueOf(later.plus(ACTIVE_TTL).getEpochSecond()));
    }

    @Test
    void expiredMatchIsNotFoundEvenBeforeDynamoDbDeletesIt() {
        repositoryAt(NOW).save(match("match-1", MatchStatus.IN_PROGRESS));

        Instant justBeforeExpiry = NOW.plus(ACTIVE_TTL).minusSeconds(1);
        Instant atExpiry = NOW.plus(ACTIVE_TTL);

        assertThat(repositoryAt(justBeforeExpiry).findById("match-1")).isPresent();
        assertThat(repositoryAt(atExpiry).findById("match-1")).isEmpty();
        assertThat(storedItem("match-1")).isNotEmpty(); // still physically present
    }

    @Test
    void unknownMatchIsNotFound() {
        assertThat(repositoryAt(NOW).findById("missing")).isEmpty();
    }

    private MatchStateRepository repositoryAt(Instant instant) {
        return new MatchStateRepository(DynamoDbLocal.enhancedClient(), objectMapper,
                Clock.fixed(instant, ZoneOffset.UTC), tableName, ACTIVE_TTL, FINISHED_TTL);
    }

    private Map<String, AttributeValue> storedItem(String matchId) {
        return DynamoDbLocal.client()
                .getItem(request -> request.tableName(tableName).key(Map.of("matchId", AttributeValue.fromS(matchId))))
                .item();
    }

    private static MatchState match(String matchId, MatchStatus status) {
        UserMatchState initiator = new UserMatchState();
        initiator.setSubject("initiator-sub");
        initiator.setName("Initiator");
        initiator.setLegsWon(1);
        UserMatchState challenged = new UserMatchState();
        challenged.setSubject("challenged-sub");

        MatchState matchState = new MatchState();
        matchState.setMatchId(matchId);
        matchState.setMatchStatus(status);
        matchState.setGameMode(GameMode.REMOTE);
        matchState.setInitialStartingScore(501);
        matchState.setTotalLegs(3);
        matchState.setCurrentTurnPlayerSubject("initiator-sub");
        matchState.setInitiatorUserMatchState(initiator);
        matchState.setChallengedUserMatchState(challenged);
        return matchState;
    }
}
