package com.travelplanner.backend.controller;

import com.travelplanner.backend.client.AiServiceClient;
import com.travelplanner.backend.dto.ApplyTripFixRequest;
import com.travelplanner.backend.dto.ChatMessageResponse;
import com.travelplanner.backend.dto.CreateTripRequest;
import com.travelplanner.backend.dto.ShareLinkResponse;
import com.travelplanner.backend.dto.SharedTripResponse;
import com.travelplanner.backend.dto.TripPlanResponse;
import com.travelplanner.backend.dto.UpdateTransportRequest;
import com.travelplanner.backend.service.ChatService;
import com.travelplanner.backend.service.TripPlanService;
import com.travelplanner.backend.service.TripPlanService.CalendarFile;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * User-scoped REST endpoints for creating, listing, inspecting, and deleting trip plans.
 */
@RestController
@RequestMapping("/api/trips")
@SecurityRequirement(name = "bearerAuth")
public class TripPlanController {

    private final TripPlanService tripPlanService;
    private final ChatService chatService;
    private final AiServiceClient aiServiceClient;

    public TripPlanController(
            TripPlanService tripPlanService,
            ChatService chatService,
            AiServiceClient aiServiceClient
    ) {
        this.tripPlanService = tripPlanService;
        this.chatService = chatService;
        this.aiServiceClient = aiServiceClient;
    }

    @GetMapping("/places")
    public Map<String, Object> getDestinationPlaces(@RequestParam String city) {
        return aiServiceClient.getPlaces(city);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public TripPlanResponse createTrip(
            @Valid @RequestBody CreateTripRequest request,
            @AuthenticationPrincipal UserDetails userDetails
    ) {
        return tripPlanService.createTrip(request, userDetails.getUsername());
    }

    @GetMapping
    public List<TripPlanResponse> listTrips(@AuthenticationPrincipal UserDetails userDetails) {
        return tripPlanService.getTripsForUser(userDetails.getUsername());
    }

    @GetMapping("/{id}")
    public TripPlanResponse getTrip(
            @PathVariable Long id,
            @AuthenticationPrincipal UserDetails userDetails
    ) {
        return tripPlanService.getTripById(id, userDetails.getUsername());
    }

    @PatchMapping("/{id}")
    public TripPlanResponse applyTripFix(
            @PathVariable Long id,
            @Valid @RequestBody ApplyTripFixRequest request,
            @AuthenticationPrincipal UserDetails userDetails
    ) {
        return tripPlanService.applyTripFix(id, request, userDetails.getUsername());
    }

    @PatchMapping("/{id}/transport")
    public TripPlanResponse updateTransport(
            @PathVariable Long id,
            @Valid @RequestBody UpdateTransportRequest request,
            @AuthenticationPrincipal UserDetails userDetails
    ) {
        return tripPlanService.updateTransport(
                id,
                request.transport(),
                request.departureDate(),
                userDetails.getUsername()
        );
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteTrip(
            @PathVariable Long id,
            @AuthenticationPrincipal UserDetails userDetails
    ) {
        tripPlanService.deleteTrip(id, userDetails.getUsername());
    }

    @GetMapping("/{id}/messages")
    public List<ChatMessageResponse> getTripMessages(
            @PathVariable Long id,
            @AuthenticationPrincipal UserDetails userDetails
    ) {
        return chatService.getChatHistory(id, userDetails.getUsername());
    }

    @PostMapping("/{id}/share")
    public ShareLinkResponse createOrGetShareLink(
            @PathVariable Long id,
            @AuthenticationPrincipal UserDetails userDetails
    ) {
        return tripPlanService.createOrGetShareLink(id, userDetails.getUsername());
    }

    @DeleteMapping("/{id}/share")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revokeShareLink(
            @PathVariable Long id,
            @AuthenticationPrincipal UserDetails userDetails
    ) {
        tripPlanService.revokeShareLink(id, userDetails.getUsername());
    }

    @GetMapping(value = "/{id}/calendar.ics", produces = "text/calendar")
    public ResponseEntity<byte[]> exportTripCalendar(
            @PathVariable Long id,
            @AuthenticationPrincipal UserDetails userDetails
    ) {
        return buildCalendarResponse(tripPlanService.exportOwnedCalendar(id, userDetails.getUsername()));
    }

    @GetMapping("/share/{shareToken}")
    @SecurityRequirement(name = "")
    public SharedTripResponse getSharedTrip(@PathVariable String shareToken) {
        return tripPlanService.getSharedTrip(shareToken);
    }

    @GetMapping(value = "/share/{shareToken}/calendar.ics", produces = "text/calendar")
    @SecurityRequirement(name = "")
    public ResponseEntity<byte[]> exportSharedTripCalendar(@PathVariable String shareToken) {
        return buildCalendarResponse(tripPlanService.exportSharedCalendar(shareToken));
    }

    private static ResponseEntity<byte[]> buildCalendarResponse(CalendarFile file) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(new MediaType("text", "calendar", StandardCharsets.UTF_8));
        headers.setContentDisposition(ContentDisposition.attachment().filename(file.filename()).build());
        return new ResponseEntity<>(file.content(), headers, HttpStatus.OK);
    }
}
