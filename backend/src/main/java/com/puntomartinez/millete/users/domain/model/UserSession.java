package com.puntomartinez.millete.users.domain.model;

import lombok.Getter;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

@Getter
@Setter
public class UserSession {

    private UUID id;
    private UUID userId;
    private Instant createdAt;
    private boolean active;

    public UserSession() {
    }
}
