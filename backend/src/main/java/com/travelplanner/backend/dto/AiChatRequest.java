package com.travelplanner.backend.dto;

import java.util.Map;

/**
 * Internal request contract sent to Python FastAPI POST /ai/chat.
 */
public record AiChatRequest(
        String message,
        Map<String, Object> plan,
        Map<String, Object> trip
) {
}
