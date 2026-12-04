package com.tough.dartsapp.controller;

import com.tough.dartsapp.model.MatchState;
import com.tough.dartsapp.security.MatchAccess;
import com.tough.dartsapp.service.ScoreService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;

import java.security.Principal;

@Controller
public class ScoreController {

    private static final Logger LOGGER = LoggerFactory.getLogger(ScoreController.class);
    private final ScoreService scoreService;
    private final MatchAccess matchAccess;

    @Autowired
    public ScoreController(ScoreService scoreService, MatchAccess matchAccess) {
        this.scoreService = scoreService;
        this.matchAccess = matchAccess;
    }

    /**
     * The principal is set from the STOMP CONNECT token by StompAuthChannelInterceptor. Rejected updates are dropped
     * (and logged); nothing is broadcast or stored.
     */
    @MessageMapping("/match/remote/{matchId}/updateState")
    public void updateRemoteMatchState(@DestinationVariable String matchId, @Payload MatchState matchState, Principal principal) {

        LOGGER.info("Message received for match id: {}", matchId);

        if (principal == null) {
            throw new AccessDeniedException("STOMP session is not authenticated");
        }
        matchAccess.checkRemoteUpdate(matchId, principal.getName(), matchState);

        scoreService.updateRemoteMatchState(matchState);
    }

    @PutMapping("/match/local/{matchId}/updateState")
    public ResponseEntity<Void> updateLocalMatchState(@PathVariable String matchId, @RequestBody MatchState matchState,
                                                      @AuthenticationPrincipal Jwt jwt) {
        LOGGER.info("PUT match/local/{}/updateState called", matchId);

        matchAccess.checkLocalUpdate(matchId, jwt.getSubject(), matchState);

        scoreService.updateLocalMatchState(matchState);

        return ResponseEntity.noContent().build();
    }
}
