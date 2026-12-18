package com.travelplanner.backend.dto;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import java.math.BigDecimal;

/**
 * Client request payload for generating and persisting a new AI travel plan.
 */
public record CreateTripRequest(
        @NotBlank(message = "source is required")
        String source,

        @NotBlank(message = "destination is required")
        String destination,

        @NotNull(message = "budget is required")
        @DecimalMin(value = "1.0", message = "budget must be greater than 0")
        BigDecimal budget,

        @Min(value = 1, message = "travelers must be at least 1")
        int travelers,

        @Min(value = 1, message = "days must be at least 1")
        int days,

        String travelType,

        @Pattern(
                regexp = "^(Flight|Train|Bus|Cab)$",
                message = "forcedTransport must be one of Flight, Train, Bus, Cab"
        )
        String forcedTransport,

        @Pattern(
                regexp = "^$|^\\d{4}-\\d{2}-\\d{2}$",
                message = "departureDate must follow YYYY-MM-DD"
        )
        String departureDate
) {
}
