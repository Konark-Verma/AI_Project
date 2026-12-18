package com.travelplanner.backend.dto;

import jakarta.validation.constraints.NotBlank;

/**
 * Request payload to regenerate a fresh 6-digit OTP for an active challenge.
 */
public record ResendOtpRequest(
        @NotBlank(message = "Challenge ID is required")
        String challengeId
) {
}
