package com.travelplanner.backend.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * Readiness payload returned by Python FastAPI GET /health.
 */
public record AiHealthResponse(
        String status,
        String service,
        @JsonProperty("gemini_configured") boolean geminiConfigured,
        @JsonProperty("ml_model_exists") boolean mlModelExists
) {
}
