package com.tough.dartsapp.model;

/** The public view of another player, as listed when choosing a remote opponent. */
public record UserInfo(String idpSubject, String name, String email, String location) {
}
