package com.travelplanner.backend.service;

import com.travelplanner.backend.client.AiServiceClient;
import com.travelplanner.backend.dto.AiChatRequest;
import com.travelplanner.backend.dto.AiChatResponse;
import com.travelplanner.backend.dto.ApplyChatPlanRequest;
import com.travelplanner.backend.dto.ChatMessageResponse;
import com.travelplanner.backend.dto.ChatReplyResponse;
import com.travelplanner.backend.dto.ChatRequest;
import com.travelplanner.backend.dto.TripPlanResponse;
import com.travelplanner.backend.entity.ChatMessage;
import com.travelplanner.backend.entity.MessageSender;
import com.travelplanner.backend.entity.TripPlan;
import com.travelplanner.backend.repository.ChatMessageRepository;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Coordinates user-scoped AI chat, replanning preview/apply persistence, and message history retrieval.
 */
@Service
public class ChatService {

    private final AiServiceClient aiServiceClient;
    private final TripPlanService tripPlanService;
    private final ChatMessageRepository chatMessageRepository;
    private final TransactionTemplate transactionTemplate;

    public ChatService(
            AiServiceClient aiServiceClient,
            TripPlanService tripPlanService,
            ChatMessageRepository chatMessageRepository,
            TransactionTemplate transactionTemplate
    ) {
        this.aiServiceClient = aiServiceClient;
        this.tripPlanService = tripPlanService;
        this.chatMessageRepository = chatMessageRepository;
        this.transactionTemplate = transactionTemplate;
    }

    public ChatReplyResponse sendMessage(ChatRequest request, String userEmail) {
        String userMessage = request.message().trim();

        if (request.tripId() == null) {
            AiChatResponse aiResponse = aiServiceClient.chat(new AiChatRequest(userMessage, null, null));
            return new ChatReplyResponse(
                    null,
                    aiResponse.reply(),
                    aiResponse.replanned(),
                    false,
                    aiResponse.plan(),
                    aiResponse.previousPlan(),
                    aiResponse.trip(),
                    aiResponse.appliedChanges(),
                    safeDiffItems(aiResponse.diffItems())
            );
        }

        Long tripId = request.tripId();
        TripPlan trip = tripPlanService.findOwnedEntityById(tripId, userEmail);
        Map<String, Object> currentPlan = tripPlanService.deserializePlan(trip.getPlanPayload());
        Map<String, Object> tripContext = buildTripContext(trip);

        AiChatResponse aiResponse = aiServiceClient.chat(new AiChatRequest(userMessage, currentPlan, tripContext));
        boolean previewOnly = Boolean.TRUE.equals(request.previewOnly());
        boolean hasProposal = aiResponse.replanned() && aiResponse.plan() != null;
        boolean shouldAutoApply = !previewOnly && hasProposal;

        transactionTemplate.executeWithoutResult(status -> {
            TripPlan managedTrip = tripPlanService.findOwnedEntityById(tripId, userEmail);
            chatMessageRepository.save(new ChatMessage(managedTrip, MessageSender.USER, userMessage, false));
            chatMessageRepository.save(
                    new ChatMessage(managedTrip, MessageSender.ASSISTANT, aiResponse.reply(), shouldAutoApply)
            );
            if (shouldAutoApply) {
                tripPlanService.applyReplan(managedTrip, aiResponse.plan(), aiResponse.trip());
            }
        });

        return new ChatReplyResponse(
                tripId,
                aiResponse.reply(),
                aiResponse.replanned(),
                shouldAutoApply,
                aiResponse.plan(),
                currentPlan,
                aiResponse.trip(),
                aiResponse.appliedChanges(),
                safeDiffItems(aiResponse.diffItems())
        );
    }

    @Transactional
    public TripPlanResponse applyProposal(ApplyChatPlanRequest request, String userEmail) {
        TripPlanResponse updated = tripPlanService.applyReplanAndReturn(
                request.tripId(),
                userEmail,
                request.plan(),
                request.trip()
        );
        TripPlan managedTrip = tripPlanService.findOwnedEntityById(request.tripId(), userEmail);
        String note = (request.summary() != null && !request.summary().isBlank())
                ? "Applied update to saved trip: " + request.summary().trim()
                : "Applied TravelBot suggested changes to your saved trip.";
        chatMessageRepository.save(new ChatMessage(managedTrip, MessageSender.ASSISTANT, note, true));
        return updated;
    }

    private static List<Map<String, String>> safeDiffItems(List<Map<String, String>> raw) {
        return raw != null ? raw : Collections.emptyList();
    }

    @Transactional(readOnly = true)
    public List<ChatMessageResponse> getChatHistory(Long tripId, String userEmail) {
        tripPlanService.findOwnedEntityById(tripId, userEmail);
        return chatMessageRepository.findByTripPlanIdOrderByCreatedAtAsc(tripId)
                .stream()
                .map(msg -> new ChatMessageResponse(
                        msg.getId(),
                        msg.getSender().name(),
                        msg.getMessage(),
                        msg.isReplanned(),
                        msg.getCreatedAt()
                ))
                .toList();
    }

    private Map<String, Object> buildTripContext(TripPlan trip) {
        Map<String, Object> context = new LinkedHashMap<>();
        context.put("source", trip.getSource());
        context.put("destination", trip.getDestination());
        context.put("budget", trip.getBudget());
        context.put("travelers", trip.getTravelers());
        context.put("days", trip.getDays());
        context.put("travel_type", trip.getTravelType().toApiValue());
        if (trip.getDepartureDate() != null && !trip.getDepartureDate().isBlank()) {
            context.put("departure_date", trip.getDepartureDate());
        }
        return context;
    }
}
