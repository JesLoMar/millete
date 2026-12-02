package com.puntomartinez.millete.users.infrastructure.in.controller.dto;

import java.time.Instant;
import java.util.UUID;

public record UserSessionResponseDTO(
        UUID id,
        boolean active,
        Instant createdAt
) {}
