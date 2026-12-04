package com.tough.dartsapp.matchcompletion.model;

import software.amazon.awssdk.enhanced.dynamodb.mapper.annotations.DynamoDbBean;
import software.amazon.awssdk.enhanced.dynamodb.mapper.annotations.DynamoDbPartitionKey;
import software.amazon.awssdk.enhanced.dynamodb.extensions.annotations.DynamoDbVersionAttribute;

import java.util.ArrayList;
import java.util.List;

/**
 * An item in the shared "users" table.
 *
 * <p>This service saves the whole item, and the DynamoDB mapper only maps properties that have both a getter and a
 * setter. Every attribute stored on a user must therefore be mapped here, even ones this service doesn't use
 * (email, name, location, roles), or saving stats would erase them. Keep in step with the User class in
 * match-engine, which creates users on first sign-in.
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
    public Long getVersion() {
        return version;
    }

    public void setVersion(Long version) {
        this.version = version;
    }
}
