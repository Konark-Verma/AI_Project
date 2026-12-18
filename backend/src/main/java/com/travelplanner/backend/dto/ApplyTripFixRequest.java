package com.travelplanner.backend.dto;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Pattern;
import java.math.BigDecimal;

/**
 * Payload for applying a 1-click feasibility fix (adjusted budget, days, and/or transport).
 */
public record ApplyTripFixRequest(
        @DecimalMin(value = "1", message = "budget must be greater than 0")
        BigDecimal budget,

        @Min(value = 1, message = "days must be at least 1")
        Integer days,

        @Pattern(regexp = "Flight|Train|Bus|Cab", message = "forcedTransport must be Flight, Train, Bus, or Cab")
        String forcedTransport
) {
}
