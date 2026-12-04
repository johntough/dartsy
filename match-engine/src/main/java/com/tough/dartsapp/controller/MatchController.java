package com.tough.dartsapp.controller;

import com.tough.dartsapp.model.MatchConfigRequest;
import com.tough.dartsapp.model.MatchState;
import com.tough.dartsapp.security.MatchAccess;
import com.tough.dartsapp.service.MatchService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
public class MatchController {

    private static final Logger LOGGER = LoggerFactory.getLogger(MatchController.class);

    private final MatchService matchService;
    private final MatchAccess matchAccess;

    @Autowired
    public MatchController(MatchService matchService, MatchAccess matchAccess) {
        this.matchService = matchService;
        this.matchAccess = matchAccess;
    }

    @PostMapping("match/remote/configure")
    public ResponseEntity<String> configureMatch(@RequestBody MatchConfigRequest matchConfigRequest,
                                                 @AuthenticationPrincipal Jwt jwt) {
        // The initiator is always the caller, whatever the body says.
        matchConfigRequest.setInitiatorUserSubject(jwt.getSubject());
        matchAccess.checkChallengeable(matchConfigRequest.getChallengedUserSubject(), jwt.getSubject());

        LOGGER.info("POST match/configure called by user {} to challenge user {}", matchConfigRequest.getInitiatorUserName(), matchConfigRequest.getChallengedUserName());
        String matchId = matchService.configureRemoteMatch(matchConfigRequest);
        return ResponseEntity.status(HttpStatus.CREATED).body(matchId);
    }

    @PostMapping("match/local/configure")
    public ResponseEntity<String> configureLocalMatch(@RequestBody MatchConfigRequest matchConfigRequest,
                                                      @AuthenticationPrincipal Jwt jwt) {
        // The initiator is always the caller, whatever the body says.
        matchConfigRequest.setInitiatorUserSubject(jwt.getSubject());

        LOGGER.info("POST match/local/configure called by user {} ", matchConfigRequest.getInitiatorUserName());
        String matchId = matchService.configureLocalMatch(matchConfigRequest);
        return ResponseEntity.status(HttpStatus.CREATED).body(matchId);
    }

    @GetMapping("match/restore/{matchId}")
    public ResponseEntity<MatchState> restoreMatch(@PathVariable String matchId, @AuthenticationPrincipal Jwt jwt) {
        LOGGER.info("GET match/restore/{} called", matchId);

        return ResponseEntity.ok(matchAccess.requireParticipant(matchId, jwt.getSubject()));
    }
}
