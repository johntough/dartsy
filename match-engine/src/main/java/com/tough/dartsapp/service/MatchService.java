package com.tough.dartsapp.service;

import com.tough.dartsapp.model.*;
import com.tough.dartsapp.repository.MatchStateRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.util.Optional;
import java.util.UUID;

@Service
public class MatchService {

    private static final Logger LOGGER = LoggerFactory.getLogger(MatchService.class);

    private final MatchStateRepository matchStateRepository;
    private final MatchRequestService matchRequestService;

    @Autowired
    public MatchService(MatchStateRepository matchStateRepository, MatchRequestService matchRequestService) {
        this.matchStateRepository = matchStateRepository;
        this.matchRequestService = matchRequestService;
    }

    public String configureRemoteMatch(MatchConfigRequest matchConfigRequest) {
        String matchId = UUID.randomUUID().toString();

        MatchState matchState = new MatchState();
        matchState.setMatchId(matchId);
        matchState.setMatchStatus(MatchStatus.REQUESTED);
        matchState.setGameMode(GameMode.REMOTE);
        matchState.setInitialStartingScore(matchConfigRequest.getInitialStartingScore());
        matchState.setTotalLegs(matchConfigRequest.getTotalLegs());
        matchState.setCurrentLegStarterPlayerSubject(matchConfigRequest.getCurrentLegStarterPlayerSubject());
        matchState.setCurrentTurnPlayerSubject(matchConfigRequest.getCurrentTurnPlayerSubject());

        setupUserState(matchState, matchConfigRequest);

        storeMatch(matchState);

        // Notify challenged user of match request
        matchRequestService.notifyUserOfMatchRequest(matchId, matchConfigRequest);

        return matchId;
    }

    public String configureLocalMatch(MatchConfigRequest matchConfigRequest) {

        String matchId = UUID.randomUUID().toString();

        MatchState matchState = new MatchState();
        matchState.setMatchId(matchId);
        matchState.setMatchStatus(MatchStatus.IN_PROGRESS);
        // AI matches are local too. Store the mode the UI asked for: its score updates carry it, and an update may
        // not change the stored mode (MatchAccess.checkLocalUpdate).
        matchState.setGameMode(matchConfigRequest.getGameMode() == GameMode.AI ? GameMode.AI : GameMode.LOCAL);
        matchState.setInitialStartingScore(matchConfigRequest.getInitialStartingScore());
        matchState.setTotalLegs(matchConfigRequest.getTotalLegs());
        matchState.setCurrentLegStarterPlayerSubject(matchConfigRequest.getCurrentLegStarterPlayerSubject());
        matchState.setCurrentTurnPlayerSubject(matchConfigRequest.getCurrentTurnPlayerSubject());

        setupUserState(matchState, matchConfigRequest);

        storeMatch(matchState);

        return matchId;
    }

    public Optional<MatchState> getMatchState(String matchId) {
        Optional<MatchState> matchState = matchStateRepository.findById(matchId);

        if (matchState.isEmpty()) {
            LOGGER.warn("Match state not found for match id: {}", matchId);
        }

        return matchState;
    }

    private void storeMatch(MatchState matchState) {
        matchStateRepository.save(matchState);
        LOGGER.info("New match stored with id: {}", matchState.getMatchId());
    }

    private void setupUserState(MatchState matchState, MatchConfigRequest matchConfigRequest) {
        UserMatchState initiator = new UserMatchState();
        initiator.setSubject(matchConfigRequest.getInitiatorUserSubject());
        initiator.setName(matchConfigRequest.getInitiatorUserName());
        initiator.setLocation(matchConfigRequest.getInitiatorUserLocation());

        UserMatchState challengedUser = new UserMatchState();
        challengedUser.setSubject(matchConfigRequest.getChallengedUserSubject());
        challengedUser.setName(matchConfigRequest.getChallengedUserName());
        challengedUser.setLocation(matchConfigRequest.getChallengedUserLocation());

        matchState.setInitiatorUserMatchState(initiator);
        matchState.setChallengedUserMatchState(challengedUser);
    }
}