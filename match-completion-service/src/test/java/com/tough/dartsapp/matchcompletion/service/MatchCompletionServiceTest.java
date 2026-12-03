package com.tough.dartsapp.matchcompletion.service;

import com.tough.dartsapp.matchcompletion.model.*;
import com.tough.dartsapp.matchcompletion.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class MatchCompletionServiceTest {

    private UserRepository userRepository;
    private MatchCompletionService service;

    @BeforeEach
    void setUp() {
        userRepository = mock(UserRepository.class);
        service = new MatchCompletionService(userRepository);
    }

    @Test
    void localMatchUpdatesOnlyTheInitiatorAndInitialisesMissingStats() {
        User initiator = new User();
        when(userRepository.findById("initiator-sub")).thenReturn(Optional.of(initiator));

        service.persistMatchStats(match(GameMode.LOCAL, 501, 2, 1));

        LifetimeStats stats = initiator.getLifetimeStats();
        assertThat(stats).isNotNull();
        assertThat(stats.getGamesPlayed()).isEqualTo(1);
        assertThat(stats.getGamesWon()).isEqualTo(1);
        assertThat(stats.getHighestCheckout()).isEqualTo(100);
        assertThat(stats.getBestLeg()).isEqualTo(15);
        assertThat(stats.getOneHundredPlusScores()).isEqualTo(3);
        assertThat(stats.getOneHundredFortyPlusScores()).isEqualTo(2);
        assertThat(stats.getOneHundredEightyScores()).isEqualTo(1);
        assertThat(stats.getNumberOfDartsThrown()).isEqualTo(40);
        assertThat(stats.getTotalScore()).isEqualTo(1000);

        verify(userRepository).save(initiator);
        verify(userRepository, never()).findById("challenged-sub");
    }

    @Test
    void remoteMatchUpdatesBothUsersWithTheCorrectWinner() {
        User initiator = new User();
        User challenged = new User();
        when(userRepository.findById("initiator-sub")).thenReturn(Optional.of(initiator));
        when(userRepository.findById("challenged-sub")).thenReturn(Optional.of(challenged));

        service.persistMatchStats(match(GameMode.REMOTE, 501, 1, 2));

        assertThat(initiator.getLifetimeStats().getGamesPlayed()).isEqualTo(1);
        assertThat(initiator.getLifetimeStats().getGamesWon()).isZero();
        assertThat(challenged.getLifetimeStats().getGamesPlayed()).isEqualTo(1);
        assertThat(challenged.getLifetimeStats().getGamesWon()).isEqualTo(1);
        verify(userRepository).save(initiator);
        verify(userRepository).save(challenged);
    }

    @Test
    void existingStatsAreAccumulatedAndOnlyImprovedRecordsReplaced() {
        LifetimeStats existing = new LifetimeStats();
        existing.setHighestCheckout(150);
        existing.setBestLeg(12);
        existing.setNumberOfDartsThrown(100);
        existing.setTotalScore(2000);
        User initiator = new User();
        initiator.setLifetimeStats(existing);
        when(userRepository.findById("initiator-sub")).thenReturn(Optional.of(initiator));

        service.persistMatchStats(match(GameMode.AI, 501, 2, 0));

        assertThat(existing.getHighestCheckout()).isEqualTo(150); // 100 this match is not higher
        assertThat(existing.getBestLeg()).isEqualTo(12);          // 15 darts this match is not better
        assertThat(existing.getNumberOfDartsThrown()).isEqualTo(140);
        assertThat(existing.getTotalScore()).isEqualTo(3000);
    }

    @Test
    void bestLegIsOnlyRecordedForFiveHundredAndOneMatches() {
        User initiator = new User();
        when(userRepository.findById("initiator-sub")).thenReturn(Optional.of(initiator));

        service.persistMatchStats(match(GameMode.LOCAL, 301, 2, 1));

        assertThat(initiator.getLifetimeStats().getBestLeg()).isZero();
    }

    @Test
    void missingUserIsSkippedWithoutFailing() {
        when(userRepository.findById(any())).thenReturn(Optional.empty());

        assertThatCode(() -> service.persistMatchStats(match(GameMode.REMOTE, 501, 2, 1)))
                .doesNotThrowAnyException();

        verify(userRepository, never()).save(any());
    }

    @Test
    void concurrentModificationIsRetriedAgainstTheLatestCopy() {
        User staleCopy = new User();
        User latestCopy = new User();
        latestCopy.setName("Renamed meanwhile");
        when(userRepository.findById("initiator-sub"))
                .thenReturn(Optional.of(staleCopy))
                .thenReturn(Optional.of(latestCopy));
        doThrow(conflict()).doNothing().when(userRepository).save(any());

        service.persistMatchStats(match(GameMode.LOCAL, 501, 2, 1));

        verify(userRepository).save(staleCopy);
        verify(userRepository).save(latestCopy);
        assertThat(latestCopy.getLifetimeStats().getGamesPlayed()).isEqualTo(1);
        assertThat(latestCopy.getName()).isEqualTo("Renamed meanwhile");
    }

    @Test
    void givesUpAfterMaxAttemptsSoTheMessageIsRetried() {
        when(userRepository.findById("initiator-sub")).thenAnswer(invocation -> Optional.of(new User()));
        doThrow(conflict()).when(userRepository).save(any());

        assertThatThrownBy(() -> service.persistMatchStats(match(GameMode.LOCAL, 501, 2, 1)))
                .isInstanceOf(ConditionalCheckFailedException.class);

        verify(userRepository, times(MatchCompletionService.MAX_SAVE_ATTEMPTS)).save(any());
    }

    private static ConditionalCheckFailedException conflict() {
        return ConditionalCheckFailedException.builder().message("version mismatch").build();
    }

    private static MatchState match(GameMode gameMode, int startingScore, int initiatorLegs, int challengedLegs) {
        UserMatchState initiator = new UserMatchState();
        initiator.setSubject("initiator-sub");
        initiator.setLegsWon(initiatorLegs);
        initiator.setHighestCheckout(100);
        initiator.setBestLeg(15);
        initiator.setOneHundredCount(3);
        initiator.setOneHundredAndFortyCount(2);
        initiator.setOneHundredAndEightyCount(1);
        initiator.setTotalMatchDartsThrown(40);
        initiator.setTotalMatchScore(1000);

        UserMatchState challenged = new UserMatchState();
        challenged.setSubject("challenged-sub");
        challenged.setLegsWon(challengedLegs);

        MatchState matchState = new MatchState();
        matchState.setMatchId("match-123");
        matchState.setMatchStatus(MatchStatus.COMPLETED);
        matchState.setGameMode(gameMode);
        matchState.setInitialStartingScore(startingScore);
        matchState.setInitiatorUserMatchState(initiator);
        matchState.setChallengedUserMatchState(challenged);
        return matchState;
    }
}
