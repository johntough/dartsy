package com.tough.dartsapp.model;

import com.fasterxml.jackson.annotation.JsonIgnore;
import software.amazon.awssdk.enhanced.dynamodb.mapper.annotations.DynamoDbBean;
import software.amazon.awssdk.enhanced.dynamodb.mapper.annotations.DynamoDbPartitionKey;
import software.amazon.awssdk.enhanced.dynamodb.extensions.annotations.DynamoDbVersionAttribute;

import java.util.ArrayList;
import java.util.List;

/**
 * An item in the shared "users" table.
 *
 * <p>This service saves the whole item, and the DynamoDB mapper only maps properties that have both a getter and a
 * setter. Every attribute stored on a user must therefore be mapped here, even ones this service doesn't change
 * (roles, lifetimeStats), or a profile save would erase them.
 *
 * <p>match-completion-service (a TypeScript Lambda) writes only {@code lifetimeStats} and {@code version}, with the
 * same version rule as {@code @DynamoDbVersionAttribute}, so its writes and ours detect each other. Because this class
 * saves the whole item, {@link LifetimeStats} must map every stats field that function writes.
 *
 * <p>match-engine also creates users, on first sign-in ({@code PUT /user/me}). {@code idpSubject} is the Cognito
 * {@code sub}.
 */
@DynamoDbBean
public class User {

    private String idpSubject;

    private String email;

    private String name;

    private String location;

    private List<String> roles = new ArrayList<>();

    private LifetimeStats lifetimeStats;

    private Long version;

    @DynamoDbPartitionKey
    public String getIdpSubject() {
        return idpSubject;
    }

    public void setIdpSubject(String idpSubject) {
        this.idpSubject = idpSubject;
    }

    public String getEmail() {
        return email;
    }

    public void setEmail(String email) {
        this.email = email;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getLocation() {
        return location;
    }

    public void setLocation(String location) {
        this.location = location;
    }

    public List<String> getRoles() {
        return roles;
    }

    public void setRoles(List<String> roles) {
        this.roles = roles;
    }

    public void setLifetimeStats(LifetimeStats lifetimeStats) {
        this.lifetimeStats = lifetimeStats;
    }

    public LifetimeStats getLifetimeStats() {
        return lifetimeStats;
    }

    /** Optimistic locking: incremented on every write; a write based on an out-of-date copy is rejected. */
    @DynamoDbVersionAttribute
    @JsonIgnore
    public Long getVersion() {
        return version;
    }

    @JsonIgnore
    public void setVersion(Long version) {
        this.version = version;
    }
}
