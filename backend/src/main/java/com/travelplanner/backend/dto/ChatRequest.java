package com.travelplanner.backend.dto;

import jakarta.validation.constraints.NotBlank;

/**
 * Client request payload for trip Q&A or AI replanning.
 * If tripId is provided, context is loaded from MySQL and messages are persisted.
 */
public record ChatRequest(
        Long tripId,

        @NotBlank(message = "message is required")
        String message,

        Boolean previewOnly
) {
}
