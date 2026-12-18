package com.travelplanner.backend.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;

/**
 * Request payload for switching a saved trip's transport mode.
 */
public record UpdateTransportRequest(
        @NotBlank(message = "transport is required")
        @Pattern(
                regexp = "^(Flight|Train|Bus|Cab)$",
                message = "transport must be one of Flight, Train, Bus, Cab"
        )
        String transport,

        @Pattern(
                regexp = "^$|^\\d{4}-\\d{2}-\\d{2}$",
                message = "departureDate must follow YYYY-MM-DD"
        )
        String departureDate
) {
}
