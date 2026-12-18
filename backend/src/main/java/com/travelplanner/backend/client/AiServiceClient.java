package com.travelplanner.backend.client;

import com.travelplanner.backend.dto.AiChatRequest;
import com.travelplanner.backend.dto.AiChatResponse;
import com.travelplanner.backend.dto.AiHealthResponse;
import com.travelplanner.backend.dto.AiPlanRequest;
import com.travelplanner.backend.exception.AiServiceException;
import java.util.Map;
import java.util.function.Supplier;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/**
 * Typed HTTP gateway to the internal Python FastAPI AI/ML microservice.
 */
@Component
public class AiServiceClient {

    private static final ParameterizedTypeReference<Map<String, Object>> MAP_TYPE =
            new ParameterizedTypeReference<>() {};

    private final RestClient aiRestClient;

    public AiServiceClient(RestClient aiRestClient) {
        this.aiRestClient = aiRestClient;
    }

    public AiHealthResponse checkHealth() {
        return executeCall("health check", () -> aiRestClient.get()
                .uri("/health")
                .retrieve()
                .body(AiHealthResponse.class));
    }

    public Map<String, Object> getPlaces(String city) {
        return executeCall("places lookup", () -> aiRestClient.get()
                .uri(uriBuilder -> uriBuilder.path("/ai/places").queryParam("city", city).build())
                .retrieve()
                .body(MAP_TYPE));
    }

    public Map<String, Object> generatePlan(AiPlanRequest request) {
        return executeCall("trip planning", () -> aiRestClient.post()
                .uri("/ai/plan")
                .contentType(MediaType.APPLICATION_JSON)
                .body(request)
                .retrieve()
                .body(MAP_TYPE));
    }

    public AiChatResponse chat(AiChatRequest request) {
        return executeCall("AI chat", () -> aiRestClient.post()
                .uri("/ai/chat")
                .contentType(MediaType.APPLICATION_JSON)
                .body(request)
                .retrieve()
                .body(AiChatResponse.class));
    }

    private <T> T executeCall(String operation, Supplier<T> call) {
        try {
            T result = call.get();
            if (result == null) {
                throw new AiServiceException("AI service returned an empty response for " + operation);
            }
            return result;
        } catch (RestClientException ex) {
            throw new AiServiceException("AI service failed during " + operation + ": " + ex.getMessage(), ex);
        }
    }
}
