package com.travelplanner.backend.controller;

import com.travelplanner.backend.client.AiServiceClient;
import com.travelplanner.backend.dto.AiHealthResponse;
import com.travelplanner.backend.exception.AiServiceException;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Health check reporting Spring Boot status and connectivity to the Python AI service.
 */
@RestController
@RequestMapping("/api/health")
public class HealthController {

    private final AiServiceClient aiServiceClient;

    public HealthController(AiServiceClient aiServiceClient) {
        this.aiServiceClient = aiServiceClient;
    }

    @GetMapping
    public Map<String, Object> health() {
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("status", "UP");
        response.put("service", "travel-planner-backend");
        try {
            AiHealthResponse aiHealth = aiServiceClient.checkHealth();
            response.put("aiService", aiHealth);
        } catch (AiServiceException ex) {
            response.put("aiService", Map.of("status", "DOWN", "error", ex.getMessage()));
        }
        return response;
    }
}
