package com.travelplanner.backend.dto;

/**
 * Response returned when Step 1 credentials pass and a 6-digit OTP challenge is issued.
 */
public record OtpChallengeResponse(
        String challengeId,
        String maskedEmail,
        long expiresInSeconds,
        String deliveryChannel,
        String devOtp,
        String message
) {
}
