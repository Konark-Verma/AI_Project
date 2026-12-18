package com.travelplanner.backend.dto;

import jakarta.validation.constraints.NotNull;
import java.util.Map;

/**
 * Request payload to apply a previewed TravelBot replan proposal to a saved TripPlan.
 */
public record ApplyChatPlanRequest(
        @NotNull(message = "tripId is required")
        Long tripId,

        @NotNull(message = "plan is required")
        Map<String, Object> plan,

        Map<String, Object> trip,

        String summary
) {
}
