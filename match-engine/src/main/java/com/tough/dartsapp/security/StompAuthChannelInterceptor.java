package com.tough.dartsapp.security;

import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.stereotype.Component;

import java.security.Principal;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Authenticates the STOMP session. SockJS can't send headers on the HTTP handshake, so the UI sends its access token
 * in the CONNECT frame's {@code Authorization} header. It's validated with the same {@link JwtDecoder} as HTTP
 * requests, and becomes the session's {@link Principal}.
 *
 * <p>Also authorizes what the session can do: SUBSCRIBE only to {@code /topic/match/{id}} of a match the caller takes
 * part in, and SEND only to {@code /app/match/remote/{id}/updateState}. The participant check for SEND happens in
 * {@code ScoreController}, which also checks the message body, so the match is only read once.
 *
 * <p>Throwing here makes Spring send an ERROR frame and close the connection.
 */
@Component
public class StompAuthChannelInterceptor implements ChannelInterceptor {

    private static final Pattern MATCH_TOPIC = Pattern.compile("^/topic/match/([^/]+)$");
    private static final Pattern REMOTE_UPDATE = Pattern.compile("^/app/match/remote/[^/]+/updateState$");

    private final JwtDecoder jwtDecoder;
    private final MatchAccess matchAccess;

    public StompAuthChannelInterceptor(JwtDecoder jwtDecoder, MatchAccess matchAccess) {
        this.jwtDecoder = jwtDecoder;
        this.matchAccess = matchAccess;
    }

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (accessor == null || accessor.getCommand() == null) {
            return message; // heartbeats
        }

        StompCommand command = accessor.getCommand();
        if (command == StompCommand.CONNECT) {
            accessor.setUser(authenticate(accessor.getFirstNativeHeader("Authorization")));
        } else if (command == StompCommand.SUBSCRIBE) {
            String subject = requireUser(accessor);
            Matcher matcher = MATCH_TOPIC.matcher(String.valueOf(accessor.getDestination()));
            if (!matcher.matches()) {
                throw new AccessDeniedException("Subscribing to " + accessor.getDestination() + " is not allowed");
            }
            matchAccess.requireParticipant(matcher.group(1), subject);
        } else if (command == StompCommand.SEND) {
            requireUser(accessor);
            if (!REMOTE_UPDATE.matcher(String.valueOf(accessor.getDestination())).matches()) {
                throw new AccessDeniedException("Sending to " + accessor.getDestination() + " is not allowed");
            }
        }
        return message;
    }

    private JwtAuthenticationToken authenticate(String authorizationHeader) {
        if (authorizationHeader == null || !authorizationHeader.startsWith("Bearer ")) {
            throw new AccessDeniedException("STOMP CONNECT without a bearer token");
        }
        try {
            Jwt jwt = jwtDecoder.decode(authorizationHeader.substring("Bearer ".length()));
            return new JwtAuthenticationToken(jwt);
        } catch (JwtException e) {
            throw new AccessDeniedException("STOMP CONNECT with an invalid token", e);
        }
    }

    private static String requireUser(StompHeaderAccessor accessor) {
        Principal user = accessor.getUser();
        if (user == null) {
            throw new AccessDeniedException("STOMP session is not authenticated");
        }
        return user.getName();
    }
}
