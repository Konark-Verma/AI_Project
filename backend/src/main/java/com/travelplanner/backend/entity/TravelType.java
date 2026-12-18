package com.travelplanner.backend.entity;

/**
 * Supported travel scopes normalized from API or AI-service payloads.
 */
public enum TravelType {
    CITY,
    INTERNATIONAL;

    public static TravelType fromString(String value) {
        if (value == null) {
            return CITY;
        }
        String normalized = value.trim().toUpperCase();
        if ("INTERNATIONAL".equals(normalized)) {
            return INTERNATIONAL;
        }
        return CITY;
    }

    public String toApiValue() {
        return name().toLowerCase();
    }
}
