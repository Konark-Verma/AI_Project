package com.travelplanner.backend.dto;

import java.time.Instant;

/**
 * Public user profile DTO (never exposes password hashes).
 */
public record UserResponse(
        Long id,
        String name,
        String email,
        String role,
        Instant createdAt
) {
}
