package com.travelplanner.backend.dto;

import java.util.List;
import java.util.Map;

/**
 * Public API response DTO returned by POST /api/chat.
 */
public record ChatReplyResponse(
        Long tripId,
        String reply,
        boolean replanned,
        boolean applied,
        Map<String, Object> plan,
        Map<String, Object> previousPlan,
        Map<String, Object> trip,
        Map<String, Object> appliedChanges,
        List<Map<String, String>> diffItems
) {
}
