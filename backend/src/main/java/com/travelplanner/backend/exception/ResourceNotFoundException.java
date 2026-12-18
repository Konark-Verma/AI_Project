package com.travelplanner.backend.exception;

/**
 * Thrown when a requested database entity does not exist.
 */
public class ResourceNotFoundException extends RuntimeException {

    public ResourceNotFoundException(String message) {
        super(message);
    }
}
