package com.tough.dartsapp.matchcompletion.service;

import com.tough.dartsapp.matchcompletion.model.*;
import com.tough.dartsapp.matchcompletion.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;

import java.util.Optional;

@Service
public class MatchCompletionService {

    private static final Logger LOGGER = LoggerFactory.getLogger(MatchCompletionService.class);

    static final int MAX_SAVE_ATTEMPTS = 3;

    private final UserRepository userRepository;

    @Autowired
    public MatchCompletionService(UserRepository userRepository) {
        this.userRepository = userRepository;
    }

    public void persistMatchStats(MatchState matchState) {

        switch (matchState.getGameMode()) {
            case GameMode.LOCAL:
            case GameMode.AI:
                updateUserStats(matchState.getInitiatorUserMatchState(), matchState.getInitialStartingScore(), isInitiatorWinner(matchState));
                break;
            case GameMode.REMOTE:
                updateUserStats(matchState.getInitiatorUserMatchState(), matchState.getInitialStartingScore(), isInitiatorWinner(matchState));
                updateUserStats(matchState.getChallengedUserMatchState(), matchState.getInitialStartingScore(), !isInitiatorWinner(matchState));
                break;
        }
    }

    private void updateUserStats(UserMatchState userMatchState, int initialStartingScore, boolean isUserWinner) {

        // The user can be changed by match-engine (profile edits) between our read and our save. The save is
        // rejected if so (optimistic locking); re-read and re-apply the stats to the latest copy.
        for (int attempt = 1; ; attempt++) {
            Optional<User> existingUser = userRepository.findById(userMatchState.getSubject());

            if (existingUser.isEmpty()) {
                LOGGER.error("Unable to persist match stats for User: {}. User not found in DB.", userMatchState.getSubject());
                return;
            }

            User user = existingUser.get();
            applyMatchStats(user, userMatchState, initialStartingScore, isUserWinner);

            try {
                userRepository.save(user);
            } catch (ConditionalCheckFailedException e) {
                if (attempt >= MAX_SAVE_ATTEMPTS) {
                    // Rethrow so the SQS message is retried and, if it keeps failing, dead-lettered.
                    throw e;
                }
                LOGGER.warn("User {} was modified concurrently; retrying stats update (attempt {} of {})",
                        userMatchState.getSubject(), attempt + 1, MAX_SAVE_ATTEMPTS);
                continue;
            }

            LOGGER.info("Match stats persisted for user: {}. Match Won: {}, Best Leg: {}, Highest Checkout: {}, 100+: {}, 140+: {}, 180: {}, Total Darts Thrown: {}",
                userMatchState.getSubject(),
                isUserWinner,
                userMatchState.getBestLeg(),
                userMatchState.getHighestCheckout(),
                userMatchState.getOneHundredCount(),
                userMatchState.getOneHundredAndFortyCount(),
                userMatchState.getOneHundredAndEightyCount(),
                userMatchState.getTotalMatchDartsThrown()
            );
            return;
        }
    }

    private void applyMatchStats(User user, UserMatchState userMatchState, int initialStartingScore, boolean isUserWinner) {
        // No stats are set when the user is created by the authentication service. Initialising LifetimeStats here if first time.
        if (user.getLifetimeStats() == null) {
            user.setLifetimeStats(new LifetimeStats());
        }

        user.getLifetimeStats().incrementGamesPlayed();
        if (isUserWinner) {
            user.getLifetimeStats().incrementGamesWon();
        }


        if (userMatchState.getHighestCheckout() > user.getLifetimeStats().getHighestCheckout()) {
            user.getLifetimeStats().setHighestCheckout(userMatchState.getHighestCheckout());
        }

        if (initialStartingScore == 501) {
            int bestLeg = userMatchState.getBestLeg();
            int lifetimeBest = user.getLifetimeStats().getBestLeg();

            if (bestLeg > 0 && (lifetimeBest == 0 || bestLeg < lifetimeBest)) {
                user.getLifetimeStats().setBestLeg(bestLeg);
            }
        }


        user.getLifetimeStats().setOneHundredPlusScores(user.getLifetimeStats().getOneHundredPlusScores() + userMatchState.getOneHundredCount());
        user.getLifetimeStats().setOneHundredFortyPlusScores(user.getLifetimeStats().getOneHundredFortyPlusScores() + userMatchState.getOneHundredAndFortyCount());
        user.getLifetimeStats().setOneHundredEightyScores(user.getLifetimeStats().getOneHundredEightyScores() + userMatchState.getOneHundredAndEightyCount());

        user.getLifetimeStats().setNumberOfDartsThrown(user.getLifetimeStats().getNumberOfDartsThrown() + userMatchState.getTotalMatchDartsThrown());
        user.getLifetimeStats().setTotalScore(user.getLifetimeStats().getTotalScore() + userMatchState.getTotalMatchScore());
    }

    private boolean isInitiatorWinner(MatchState matchState) {
        return matchState.getInitiatorUserMatchState().getLegsWon() > matchState.getChallengedUserMatchState().getLegsWon();
    }
}
