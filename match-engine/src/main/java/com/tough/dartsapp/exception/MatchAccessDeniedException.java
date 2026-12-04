package com.tough.dartsapp.exception;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.ResponseStatus;

/** The caller is signed in but isn't allowed to do this to the match (403). */
@ResponseStatus(HttpStatus.FORBIDDEN)
public class MatchAccessDeniedException extends RuntimeException {
    public MatchAccessDeniedException(String message) {
        super(message);
    }
}
