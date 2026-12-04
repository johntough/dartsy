package com.tough.dartsapp.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/** The fields used from Cognito's /oauth2/userInfo response. */
@JsonIgnoreProperties(ignoreUnknown = true)
public record CognitoUserInfo(String email, String name) {
}
