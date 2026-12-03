package com.tough.dartsapp.exception;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.ResponseStatus;

/** The user kept being modified by another service while we tried to save, so the update was abandoned. */
@ResponseStatus(HttpStatus.CONFLICT)
public class ConcurrentUserUpdateException extends RuntimeException {
    public ConcurrentUserUpdateException(String message, Throwable cause) {
        super(message, cause);
    }
}
