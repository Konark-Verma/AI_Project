package com.travelplanner.backend.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;
import java.util.Map;

/**
 * Internal response contract received from Python FastAPI POST /ai/chat.
 */
public record AiChatResponse(
        String reply,
        boolean replanned,
        Map<String, Object> plan,
        @JsonProperty("previous_plan") Map<String, Object> previousPlan,
        Map<String, Object> trip,
        @JsonProperty("applied_changes") Map<String, Object> appliedChanges,
        @JsonProperty("diff_items") List<Map<String, String>> diffItems
) {
    public AiChatResponse(
            String reply,
            boolean replanned,
            Map<String, Object> plan,
            Map<String, Object> previousPlan,
            Map<String, Object> trip,
            Map<String, Object> appliedChanges
    ) {
        this(reply, replanned, plan, previousPlan, trip, appliedChanges, List.of());
    }
}
