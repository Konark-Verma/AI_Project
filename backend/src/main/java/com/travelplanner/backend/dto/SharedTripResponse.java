package com.travelplanner.backend.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Map;

/**
 * Public read-only projection of a shared TripPlan (excludes private user PII and chat history).
 */
public record SharedTripResponse(
        String shareToken,
        String source,
        String destination,
        BigDecimal budget,
        int travelers,
        int days,
        String travelType,
        String transport,
        Double distanceKm,
        String departureDate,
        Map<String, Object> plan,
        Instant createdAt
) {
}
