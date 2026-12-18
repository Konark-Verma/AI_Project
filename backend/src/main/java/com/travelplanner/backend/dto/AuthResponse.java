package com.travelplanner.backend.dto;

/**
 * Authentication response carrying a signed JWT and user profile.
 */
public record AuthResponse(
        String token,
        String tokenType,
        long expiresInMs,
        UserResponse user
) {
}
