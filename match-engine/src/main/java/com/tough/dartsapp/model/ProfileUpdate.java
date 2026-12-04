package com.tough.dartsapp.model;

/** The only user fields a user can change about themselves. */
public record ProfileUpdate(String name, String location) {
}
