package com.travelplanner.backend.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Map;

/**
 * Public API response DTO representing a persisted TripPlan and its AI payload.
 */
public record TripPlanResponse(
        Long id,
        String source,
        String destination,
        BigDecimal budget,
        int travelers,
        int days,
        String travelType,
        String transport,
        Double distanceKm,
        String departureDate,
        String shareToken,
        Map<String, Object> plan,
        Instant createdAt
) {
}
