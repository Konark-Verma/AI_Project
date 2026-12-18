package com.travelplanner.backend.exception;

/**
 * Thrown when registering with an email that already exists.
 */
public class DuplicateEmailException extends RuntimeException {

    public DuplicateEmailException(String message) {
        super(message);
    }
}
