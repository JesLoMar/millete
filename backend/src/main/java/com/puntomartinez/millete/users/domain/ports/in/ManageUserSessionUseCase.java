package com.puntomartinez.millete.users.domain.ports.in;

import com.puntomartinez.millete.users.domain.model.UserSession;

import java.util.UUID;

public interface ManageUserSessionUseCase {

    UserSession createSession(UUID userId);

    void markSessionAsInactive(UUID sessionId);
}
