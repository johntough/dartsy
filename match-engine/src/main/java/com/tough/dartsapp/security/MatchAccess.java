package com.tough.dartsapp.security;

import com.tough.dartsapp.exception.InvalidMatchRequestException;
import com.tough.dartsapp.exception.MatchAccessDeniedException;
import com.tough.dartsapp.exception.MatchNotFoundException;
import com.tough.dartsapp.model.GameMode;
import com.tough.dartsapp.model.MatchState;
import com.tough.dartsapp.model.MatchStatus;
import com.tough.dartsapp.model.UserMatchState;
import com.tough.dartsapp.repository.MatchStateRepository;
import com.tough.dartsapp.repository.UserRepository;
import org.springframework.stereotype.Component;

import java.util.Objects;

/**
 * Who may do what to a match. Being signed in isn't enough: the caller must take part in the match, and for some
 * actions be a particular player. The caller's subject always comes from their token.
 *
 * <p>Participants are the initiator and, in REMOTE matches, the challenged user. In LOCAL and AI matches the second
 * player is a placeholder, so only the initiator counts.
 *
 * <p>Unknown match: {@link MatchNotFoundException} (404). Not allowed: {@link MatchAccessDeniedException} (403).
 * Allowed caller, unacceptable content: {@link InvalidMatchRequestException} (400).
 */
@Component
public class MatchAccess {

    private final MatchStateRepository matchStateRepository;
    private final UserRepository userRepository;

    public MatchAccess(MatchStateRepository matchStateRepository, UserRepository userRepository) {
        this.matchStateRepository = matchStateRepository;
        this.userRepository = userRepository;
    }

    /** Restore, subscribe to the match topic, send remote score updates. */
    public MatchState requireParticipant(String matchId, String callerSubject) {
        MatchState match = load(matchId);
        if (!isParticipant(match, callerSubject)) {
            throw new MatchAccessDeniedException("Caller is not a participant in match " + matchId);
        }
        return match;
    }

    /** Accept or reject a match request: only the challenged user, and only while the request is open. */
    public MatchState requireOpenRequestFor(String matchId, String callerSubject) {
        MatchState match = load(matchId);
        if (match.getGameMode() != GameMode.REMOTE
                || !callerSubject.equals(subjectOf(match.getChallengedUserMatchState()))) {
            throw new MatchAccessDeniedException("Caller was not challenged in match " + matchId);
        }
        if (match.getMatchStatus() != MatchStatus.REQUESTED) {
            throw new MatchAccessDeniedException("Match " + matchId + " is no longer awaiting a response");
        }
        return match;
    }

    /**
     * A local (LOCAL or AI) score update: only the initiator, and the update may not change which match it is or who
     * is playing.
     */
    public void checkLocalUpdate(String matchId, String callerSubject, MatchState update) {
        MatchState stored = load(matchId);
        if (stored.getGameMode() == GameMode.REMOTE) {
            throw new MatchAccessDeniedException("Match " + matchId + " is not a local match");
        }
        if (!callerSubject.equals(subjectOf(stored.getInitiatorUserMatchState()))) {
            throw new MatchAccessDeniedException("Caller did not start match " + matchId);
        }
        checkSameMatch(matchId, stored, update);
    }

    /** A remote score update over STOMP: any participant, and the update may not change the match or its players. */
    public void checkRemoteUpdate(String matchId, String callerSubject, MatchState update) {
        MatchState stored = requireParticipant(matchId, callerSubject);
        if (stored.getGameMode() != GameMode.REMOTE) {
            throw new MatchAccessDeniedException("Match " + matchId + " is not a remote match");
        }
        checkSameMatch(matchId, stored, update);
    }

    /** The opponent in a new remote match must be a registered user other than the caller. */
    public void checkChallengeable(String challengedSubject, String callerSubject) {
        if (challengedSubject == null || challengedSubject.isBlank()) {
            throw new InvalidMatchRequestException("No opponent given");
        }
        if (challengedSubject.equals(callerSubject)) {
            throw new InvalidMatchRequestException("A user can't challenge themselves");
        }
        if (userRepository.findById(challengedSubject).isEmpty()) {
            throw new InvalidMatchRequestException("Opponent is not a registered user");
        }
    }

    private MatchState load(String matchId) {
        return matchStateRepository.findById(matchId).orElseThrow(() -> new MatchNotFoundException(matchId));
    }

    private static boolean isParticipant(MatchState match, String subject) {
        if (subject == null) {
            return false;
        }
        if (subject.equals(subjectOf(match.getInitiatorUserMatchState()))) {
            return true;
        }
        return match.getGameMode() == GameMode.REMOTE
                && subject.equals(subjectOf(match.getChallengedUserMatchState()));
    }

    private static void checkSameMatch(String matchId, MatchState stored, MatchState update) {
        if (update == null
                || !matchId.equals(update.getMatchId())
                || stored.getGameMode() != update.getGameMode()
                || !Objects.equals(subjectOf(stored.getInitiatorUserMatchState()), subjectOf(update.getInitiatorUserMatchState()))
                || !Objects.equals(subjectOf(stored.getChallengedUserMatchState()), subjectOf(update.getChallengedUserMatchState()))) {
            throw new InvalidMatchRequestException("Update for match " + matchId + " does not match the stored match or players");
        }
    }

    private static String subjectOf(UserMatchState player) {
        return player == null ? null : player.getSubject();
    }
}
