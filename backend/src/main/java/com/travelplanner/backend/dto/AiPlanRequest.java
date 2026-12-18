package com.travelplanner.backend.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.math.BigDecimal;

/**
 * Internal request contract sent to Python FastAPI POST /ai/plan.
 */
public record AiPlanRequest(
        String source,
        String destination,
        BigDecimal budget,
        int travelers,
        int days,
        @JsonProperty("travel_type") String travelType,
        @JsonProperty("forced_transport") String forcedTransport,
        @JsonProperty("departure_date") String departureDate
) {
}
