package com.travelplanner.backend.exception;

/**
 * Thrown when the internal Python AI/ML microservice fails or is unreachable.
 */
public class AiServiceException extends RuntimeException {

    public AiServiceException(String message, Throwable cause) {
        super(message, cause);
    }

    public AiServiceException(String message) {
        super(message);
    }
}
