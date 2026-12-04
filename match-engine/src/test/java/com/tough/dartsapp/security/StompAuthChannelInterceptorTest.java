package com.tough.dartsapp.security;

import com.tough.dartsapp.exception.MatchAccessDeniedException;
import com.tough.dartsapp.model.GameMode;
import com.tough.dartsapp.model.MatchState;
import com.tough.dartsapp.model.MatchStatus;
import com.tough.dartsapp.model.UserMatchState;
import com.tough.dartsapp.repository.MatchStateRepository;
import com.tough.dartsapp.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.oauth2.jwt.BadJwtException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;

import java.security.Principal;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class StompAuthChannelInterceptorTest {

    private final MessageChannel channel = mock(MessageChannel.class);
    private JwtDecoder jwtDecoder;
    private MatchStateRepository matchStateRepository;
    private StompAuthChannelInterceptor interceptor;

    @BeforeEach
    void setUp() {
        jwtDecoder = mock(JwtDecoder.class);
        matchStateRepository = mock(MatchStateRepository.class);
        interceptor = new StompAuthChannelInterceptor(jwtDecoder,
                new MatchAccess(matchStateRepository, mock(UserRepository.class)));
    }

    @Test
    void connectWithAValidTokenSetsThePrincipal() {
        when(jwtDecoder.decode("good-token")).thenReturn(jwt("alice"));
        StompHeaderAccessor accessor = accessor(StompCommand.CONNECT);
        accessor.setNativeHeader("Authorization", "Bearer good-token");

        Message<?> result = interceptor.preSend(message(accessor), channel);

        StompHeaderAccessor resultAccessor = MessageHeaderAccessor.getAccessor(result, StompHeaderAccessor.class);
        assertThat(resultAccessor.getUser()).isInstanceOf(JwtAuthenticationToken.class);
        assertThat(resultAccessor.getUser().getName()).isEqualTo("alice");
    }

    @Test
    void connectWithoutATokenIsRejected() {
        assertThatThrownBy(() -> interceptor.preSend(message(accessor(StompCommand.CONNECT)), channel))
                .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    void connectWithAnInvalidTokenIsRejected() {
        when(jwtDecoder.decode("bad-token")).thenThrow(new BadJwtException("expired"));
        StompHeaderAccessor accessor = accessor(StompCommand.CONNECT);
        accessor.setNativeHeader("Authorization", "Bearer bad-token");

        assertThatThrownBy(() -> interceptor.preSend(message(accessor), channel))
                .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    void aParticipantCanSubscribeToTheirMatch() {
        when(matchStateRepository.findById("m1")).thenReturn(Optional.of(remoteMatch()));

        interceptor.preSend(message(subscribe("/topic/match/m1", "bob")), channel);
    }

    @Test
    void aNonParticipantCannotSubscribeToAMatch() {
        when(matchStateRepository.findById("m1")).thenReturn(Optional.of(remoteMatch()));

        assertThatThrownBy(() -> interceptor.preSend(message(subscribe("/topic/match/m1", "mallory")), channel))
                .isInstanceOf(MatchAccessDeniedException.class);
    }

    @Test
    void subscribingToAnythingElseIsRejected() {
        assertThatThrownBy(() -> interceptor.preSend(message(subscribe("/topic/other", "alice")), channel))
                .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    void anUnauthenticatedSessionCannotSubscribeOrSend() {
        StompHeaderAccessor subscribe = accessor(StompCommand.SUBSCRIBE);
        subscribe.setDestination("/topic/match/m1");
        StompHeaderAccessor send = accessor(StompCommand.SEND);
        send.setDestination("/app/match/remote/m1/updateState");

        assertThatThrownBy(() -> interceptor.preSend(message(subscribe), channel)).isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> interceptor.preSend(message(send), channel)).isInstanceOf(AccessDeniedException.class);
    }

    @Test
    void sendingOnlyToTheRemoteUpdateDestinationIsAllowed() {
        StompHeaderAccessor allowed = accessor(StompCommand.SEND);
        allowed.setDestination("/app/match/remote/m1/updateState");
        allowed.setUser(principal("alice"));
        StompHeaderAccessor other = accessor(StompCommand.SEND);
        other.setDestination("/topic/match/m1");
        other.setUser(principal("alice"));

        interceptor.preSend(message(allowed), channel);
        assertThatThrownBy(() -> interceptor.preSend(message(other), channel)).isInstanceOf(AccessDeniedException.class);
    }

    private static StompHeaderAccessor accessor(StompCommand command) {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(command);
        accessor.setLeaveMutable(true);
        return accessor;
    }

    private static StompHeaderAccessor subscribe(String destination, String subject) {
        StompHeaderAccessor accessor = accessor(StompCommand.SUBSCRIBE);
        accessor.setDestination(destination);
        accessor.setUser(principal(subject));
        return accessor;
    }

    private static Message<byte[]> message(StompHeaderAccessor accessor) {
        return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
    }

    private static Principal principal(String subject) {
        return new JwtAuthenticationToken(jwt(subject));
    }

    private static Jwt jwt(String subject) {
        return Jwt.withTokenValue("token").header("alg", "RS256").subject(subject).build();
    }

    private static MatchState remoteMatch() {
        MatchState match = new MatchState();
        match.setMatchId("m1");
        match.setGameMode(GameMode.REMOTE);
        match.setMatchStatus(MatchStatus.IN_PROGRESS);
        UserMatchState initiator = new UserMatchState();
        initiator.setSubject("alice");
        UserMatchState challenged = new UserMatchState();
        challenged.setSubject("bob");
        match.setInitiatorUserMatchState(initiator);
        match.setChallengedUserMatchState(challenged);
        return match;
    }
}
