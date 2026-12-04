package com.tough.dartsapp.client;

import com.tough.dartsapp.model.CognitoUserInfo;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

/**
 * Reads the caller's name and email from Cognito. Access tokens don't carry them, so on first registration match-engine
 * calls the pool's userInfo endpoint with the caller's own access token.
 */
@Component
public class CognitoUserInfoClient {

    private final RestClient restClient;
    private final String userInfoUri;

    public CognitoUserInfoClient(RestClient.Builder restClientBuilder,
                                 @Value("${cognito.user-info-uri}") String userInfoUri) {
        this.restClient = restClientBuilder.build();
        this.userInfoUri = userInfoUri;
    }

    public CognitoUserInfo fetch(String accessToken) {
        CognitoUserInfo userInfo = restClient.get()
                .uri(userInfoUri)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken)
                .retrieve()
                .body(CognitoUserInfo.class);

        if (userInfo == null) {
            throw new IllegalStateException("Cognito userInfo returned no body");
        }
        return userInfo;
    }
}
