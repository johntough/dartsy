package com.tough.dartsapp.controller;

import com.tough.dartsapp.model.MatchState;
import com.tough.dartsapp.security.MatchAccess;
import com.tough.dartsapp.service.MatchRequestService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@Controller
public class MatchRequestController {

    private static final Logger LOGGER = LoggerFactory.getLogger(MatchRequestController.class);
    private final MatchRequestService matchRequestService;
    private final MatchAccess matchAccess;

    @Autowired
    public MatchRequestController(MatchRequestService matchRequestService, MatchAccess matchAccess) {
        this.matchRequestService = matchRequestService;
        this.matchAccess = matchAccess;
    }

    /** The token is only checked when the stream opens; an open stream isn't cut off when the token expires. */
    @GetMapping("/sse/subscribe")
    public SseEmitter subscribe(@AuthenticationPrincipal Jwt jwt) {
        LOGGER.info("Subscription for SSE for user: {}", jwt.getSubject());
        return matchRequestService.subscribe(jwt.getSubject());
    }

    @PostMapping("/matchRequest/{matchId}/accept")
    public ResponseEntity<Void> acceptMatchRequest(@PathVariable String matchId, @AuthenticationPrincipal Jwt jwt) {
        MatchState match = matchAccess.requireOpenRequestFor(matchId, jwt.getSubject());
        LOGGER.info("POST /matchRequest/{}/accept called in response to user: {}", matchId, match.getInitiatorUserMatchState().getSubject());
        matchRequestService.acceptMatchRequest(match);
        return ResponseEntity.ok().build();
    }

    @PostMapping("/matchRequest/{matchId}/reject")
    public ResponseEntity<Void> rejectMatchRequest(@PathVariable String matchId, @AuthenticationPrincipal Jwt jwt) {
        MatchState match = matchAccess.requireOpenRequestFor(matchId, jwt.getSubject());
        LOGGER.info("POST /matchRequest/{}/reject called in response to user: {}", matchId, match.getInitiatorUserMatchState().getSubject());
        matchRequestService.rejectMatchRequest(match);
        return ResponseEntity.ok().build();
    }
}
