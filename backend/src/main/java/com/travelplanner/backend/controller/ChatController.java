package com.travelplanner.backend.controller;

import com.travelplanner.backend.dto.ApplyChatPlanRequest;
import com.travelplanner.backend.dto.ChatReplyResponse;
import com.travelplanner.backend.dto.ChatRequest;
import com.travelplanner.backend.dto.TripPlanResponse;
import com.travelplanner.backend.service.ChatService;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Authenticated REST endpoint for AI travel chat and trip replanning.
 */
@RestController
@RequestMapping("/api/chat")
@SecurityRequirement(name = "bearerAuth")
public class ChatController {

    private final ChatService chatService;

    public ChatController(ChatService chatService) {
        this.chatService = chatService;
    }

    @PostMapping
    public ChatReplyResponse chat(
            @Valid @RequestBody ChatRequest request,
            @AuthenticationPrincipal UserDetails userDetails
    ) {
        return chatService.sendMessage(request, userDetails.getUsername());
    }

    @PostMapping("/apply")
    public TripPlanResponse applyProposal(
            @Valid @RequestBody ApplyChatPlanRequest request,
            @AuthenticationPrincipal UserDetails userDetails
    ) {
        return chatService.applyProposal(request, userDetails.getUsername());
    }
}
