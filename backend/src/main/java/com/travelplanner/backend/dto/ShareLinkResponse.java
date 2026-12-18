package com.travelplanner.backend.dto;

/**
 * Response payload for a generated read-only trip share link.
 */
public record ShareLinkResponse(
        String shareToken,
        String sharePath
) {
}
