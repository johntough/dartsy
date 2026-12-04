package com.tough.dartsapp.service;

import com.tough.dartsapp.model.MatchConfigRequest;
import com.tough.dartsapp.model.MatchRequestPayload;
import com.tough.dartsapp.model.MatchState;
import com.tough.dartsapp.model.MatchStatus;
import com.tough.dartsapp.repository.MatchStateRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class MatchRequestService {

    private static final Logger LOGGER = LoggerFactory.getLogger(MatchRequestService.class);

    private final Map<String, SseEmitter> emitters = new ConcurrentHashMap<>();

    private final MatchStateRepository matchStateRepository;

    public MatchRequestService(MatchStateRepository matchStateRepository) {
        this.matchStateRepository = matchStateRepository;
    }

    public SseEmitter subscribe(String userSubject) {
        SseEmitter emitter = new SseEmitter(Long.MAX_VALUE);
        emitters.put(userSubject, emitter);

        emitter.onCompletion(() -> emitters.remove(userSubject));
        emitter.onTimeout(() -> emitters.remove(userSubject));
        emitter.onError(e -> emitters.remove(userSubject));

        return emitter;
    }

    // TODO: implement error handling flows
    public void notifyUserOfMatchRequest(String matchId, MatchConfigRequest matchConfigRequest) {
        SseEmitter emitter = emitters.get(matchConfigRequest.getChallengedUserSubject());

        if (emitter == null) {
            return;
        }

        MatchRequestPayload matchRequestPayload = new MatchRequestPayload(
                matchId,
                matchConfigRequest.getInitiatorUserName(),
                matchConfigRequest.getInitiatorUserSubject(),
                matchConfigRequest.getInitiatorUserLocation(),
                matchConfigRequest.getChallengedUserName(),
                matchConfigRequest.getInitialStartingScore(),
                matchConfigRequest.getTotalLegs()
        );

        try {
            LOGGER.info("Sending match request to {}", matchConfigRequest.getChallengedUserSubject());
            emitter.send(SseEmitter.event()
                    .name("match-request")
                    .data(matchRequestPayload));
        } catch (IOException e) {
            emitters.remove(matchConfigRequest.getChallengedUserSubject());
        }
    }

    /**
     * Closes the request (so it can't be answered twice) and tells the initiator. The caller has already been checked
     * to be the challenged user of a REQUESTED match.
     */
    public void acceptMatchRequest(MatchState match) {
        match.setMatchStatus(MatchStatus.IN_PROGRESS);
        matchStateRepository.save(match);
        notifyInitiator(match.getInitiatorUserMatchState().getSubject(), "match-request-accepted", "acceptance");
    }

    public void rejectMatchRequest(MatchState match) {
        match.setMatchStatus(MatchStatus.ABANDONED);
        matchStateRepository.save(match);
        notifyInitiator(match.getInitiatorUserMatchState().getSubject(), "match-request-rejected", "rejection");
    }

    private void notifyInitiator(String initiatorUserSubject, String eventName, String description) {
        SseEmitter emitter = emitters.get(initiatorUserSubject);

        if (emitter == null) {
            return;
        }

        try {
            LOGGER.info("Sending match request {} message to {}", description, initiatorUserSubject);
            emitter.send(SseEmitter.event()
                    .name(eventName)
                    .data(true));
        } catch (IOException e) {
            emitters.remove(initiatorUserSubject);
        }
    }
}