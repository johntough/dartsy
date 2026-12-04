package com.tough.dartsapp.exception;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.ResponseStatus;

/** The request is from an allowed caller but its content is not acceptable, e.g. it tries to change the players (400). */
@ResponseStatus(HttpStatus.BAD_REQUEST)
public class InvalidMatchRequestException extends RuntimeException {
    public InvalidMatchRequestException(String message) {
        super(message);
    }
}
