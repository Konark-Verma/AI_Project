package com.travelplanner.backend.exception;

/**
 * Thrown when a 2-step OTP challenge is missing, expired, exhausted, or mismatched.
 */
public class InvalidOtpException extends RuntimeException {

    public InvalidOtpException(String message) {
        super(message);
    }
}
