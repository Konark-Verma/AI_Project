package com.travelplanner.backend.dto;

import java.time.Instant;

/**
 * Public API response DTO for a single persisted chat message.
 */
public record ChatMessageResponse(
        Long id,
        String sender,
        String message,
        boolean replanned,
        Instant createdAt
) {
}
