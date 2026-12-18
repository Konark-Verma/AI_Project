package com.travelplanner.backend.exception;

/**
 * Raised when outbound OTP verification email delivery is unconfigured or fails.
 */
public class OtpDeliveryException extends RuntimeException {

    public OtpDeliveryException(String message) {
        super(message);
    }

    public OtpDeliveryException(String message, Throwable cause) {
        super(message, cause);
    }
}
