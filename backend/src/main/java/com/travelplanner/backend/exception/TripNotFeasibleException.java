package com.travelplanner.backend.exception;

import java.util.Map;

/**
 * Raised when a requested trip cannot be executed realistically with the provided budget, days, or route.
 */
public class TripNotFeasibleException extends RuntimeException {

    private final Map<String, Object> details;

    public TripNotFeasibleException(String message, Map<String, Object> details) {
        super(message);
        this.details = details;
    }

    public Map<String, Object> getDetails() {
        return details;
    }
}
