package com.travelplanner.backend.service;

import com.travelplanner.backend.client.AiServiceClient;
import com.travelplanner.backend.dto.AiPlanRequest;
import com.travelplanner.backend.dto.ApplyTripFixRequest;
import com.travelplanner.backend.dto.CreateTripRequest;
import com.travelplanner.backend.dto.ShareLinkResponse;
import com.travelplanner.backend.dto.SharedTripResponse;
import com.travelplanner.backend.dto.TripPlanResponse;
import com.travelplanner.backend.entity.TravelType;
import com.travelplanner.backend.entity.TripPlan;
import com.travelplanner.backend.entity.User;
import com.travelplanner.backend.exception.ResourceNotFoundException;
import com.travelplanner.backend.exception.TripNotFeasibleException;
import com.travelplanner.backend.repository.ChatMessageRepository;
import com.travelplanner.backend.repository.TripPlanRepository;
import com.travelplanner.backend.repository.UserRepository;
import java.math.BigDecimal;
import java.security.SecureRandom;
import java.util.Collections;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

/**
 * Orchestrates AI trip generation and user-scoped MySQL persistence for TripPlan records.
 */
@Service
public class TripPlanService {

    private static final TypeReference<Map<String, Object>> MAP_TYPE = new TypeReference<>() {};
    private static final SecureRandom SHARE_TOKEN_RANDOM = new SecureRandom();

    private final TripPlanRepository tripPlanRepository;
    private final ChatMessageRepository chatMessageRepository;
    private final UserRepository userRepository;
    private final AiServiceClient aiServiceClient;
    private final CalendarExportService calendarExportService;
    private final ObjectMapper objectMapper;
    private final TransactionTemplate transactionTemplate;

    public TripPlanService(
            TripPlanRepository tripPlanRepository,
            ChatMessageRepository chatMessageRepository,
            UserRepository userRepository,
            AiServiceClient aiServiceClient,
            CalendarExportService calendarExportService,
            ObjectMapper objectMapper,
            TransactionTemplate transactionTemplate
    ) {
        this.tripPlanRepository = tripPlanRepository;
        this.chatMessageRepository = chatMessageRepository;
        this.userRepository = userRepository;
        this.aiServiceClient = aiServiceClient;
        this.calendarExportService = calendarExportService;
        this.objectMapper = objectMapper;
        this.transactionTemplate = transactionTemplate;
    }

    /**
     * Calls Python AI outside a DB transaction so slow external APIs do not hold DB connections,
     * then persists the completed plan owned by the authenticated user.
     */
    public TripPlanResponse createTrip(CreateTripRequest request, String userEmail) {
        User owner = findUserByEmail(userEmail);
        TravelType travelType = TravelType.fromString(request.travelType());
        AiPlanRequest aiRequest = new AiPlanRequest(
                request.source().trim(),
                request.destination().trim(),
                request.budget(),
                request.travelers(),
                request.days(),
                travelType.toApiValue(),
                request.forcedTransport(),
                normalizeDepartureDate(request.departureDate())
        );

        Map<String, Object> aiPlan = aiServiceClient.generatePlan(aiRequest);
        ensureTripFeasible(aiPlan);

        TripPlan entity = new TripPlan();
        entity.setUser(owner);
        entity.setSource(aiRequest.source());
        entity.setDestination(aiRequest.destination());
        entity.setBudget(request.budget());
        entity.setTravelers(request.travelers());
        entity.setDays(request.days());
        entity.setTravelType(travelType);
        entity.setDepartureDate(aiRequest.departureDate());
        applyAiPlanFields(entity, aiPlan);

        TripPlan saved = tripPlanRepository.save(entity);
        return toResponse(saved, aiPlan);
    }

    @Transactional(readOnly = true)
    public List<TripPlanResponse> getTripsForUser(String userEmail) {
        User owner = findUserByEmail(userEmail);
        return tripPlanRepository.findByUserIdOrderByCreatedAtDesc(owner.getId())
                .stream()
                .map(trip -> toResponse(trip, deserializePlan(trip.getPlanPayload())))
                .toList();
    }

    @Transactional(readOnly = true)
    public TripPlanResponse getTripById(Long id, String userEmail) {
        TripPlan trip = findOwnedEntityById(id, userEmail);
        return toResponse(trip, deserializePlan(trip.getPlanPayload()));
    }

    public TripPlanResponse updateTransport(Long id, String transport, String departureDate, String userEmail) {
        TripPlan trip = findOwnedEntityById(id, userEmail);
        String resolvedDate = normalizeDepartureDate(departureDate) != null
                ? normalizeDepartureDate(departureDate)
                : trip.getDepartureDate();
        AiPlanRequest aiRequest = new AiPlanRequest(
                trip.getSource(),
                trip.getDestination(),
                trip.getBudget(),
                trip.getTravelers(),
                trip.getDays(),
                trip.getTravelType().toApiValue(),
                transport,
                resolvedDate
        );

        Map<String, Object> aiPlan = aiServiceClient.generatePlan(aiRequest);

        TripPlan updated = transactionTemplate.execute(status -> {
            TripPlan managed = findOwnedEntityById(id, userEmail);
            if (resolvedDate != null) {
                managed.setDepartureDate(resolvedDate);
            }
            applyAiPlanFields(managed, aiPlan);
            return tripPlanRepository.save(managed);
        });

        return toResponse(updated, aiPlan);
    }

    public TripPlanResponse applyTripFix(Long id, ApplyTripFixRequest request, String userEmail) {
        TripPlan trip = findOwnedEntityById(id, userEmail);
        BigDecimal nextBudget = request.budget() != null ? request.budget() : trip.getBudget();
        int nextDays = request.days() != null ? request.days() : trip.getDays();
        String forcedTransport = request.forcedTransport();

        AiPlanRequest aiRequest = new AiPlanRequest(
                trip.getSource(),
                trip.getDestination(),
                nextBudget,
                trip.getTravelers(),
                nextDays,
                trip.getTravelType().toApiValue(),
                forcedTransport,
                trip.getDepartureDate()
        );

        Map<String, Object> aiPlan = aiServiceClient.generatePlan(aiRequest);
        ensureTripFeasible(aiPlan);

        TripPlan updated = transactionTemplate.execute(status -> {
            TripPlan managed = findOwnedEntityById(id, userEmail);
            managed.setBudget(nextBudget);
            managed.setDays(nextDays);
            applyAiPlanFields(managed, aiPlan);
            return tripPlanRepository.save(managed);
        });

        return toResponse(updated, aiPlan);
    }

    @Transactional
    public void deleteTrip(Long id, String userEmail) {
        TripPlan trip = findOwnedEntityById(id, userEmail);
        chatMessageRepository.deleteAll(chatMessageRepository.findByTripPlanIdOrderByCreatedAtAsc(id));
        trip.getMessages().clear();
        tripPlanRepository.delete(trip);
    }

    @Transactional
    public ShareLinkResponse createOrGetShareLink(Long id, String userEmail) {
        TripPlan trip = findOwnedEntityById(id, userEmail);
        String token = trip.getShareToken();
        if (token == null || token.isBlank()) {
            token = generateShareToken();
            trip.setShareToken(token);
            tripPlanRepository.save(trip);
        }
        return new ShareLinkResponse(token, "/result.html?share=" + token);
    }

    @Transactional
    public void revokeShareLink(Long id, String userEmail) {
        TripPlan trip = findOwnedEntityById(id, userEmail);
        if (trip.getShareToken() != null) {
            trip.setShareToken(null);
            tripPlanRepository.save(trip);
        }
    }

    @Transactional(readOnly = true)
    public SharedTripResponse getSharedTrip(String shareToken) {
        TripPlan trip = findSharedEntity(shareToken);
        return new SharedTripResponse(
                trip.getShareToken(),
                trip.getSource(),
                trip.getDestination(),
                trip.getBudget(),
                trip.getTravelers(),
                trip.getDays(),
                trip.getTravelType().toApiValue(),
                trip.getTransport(),
                trip.getDistanceKm(),
                trip.getDepartureDate(),
                deserializePlan(trip.getPlanPayload()),
                trip.getCreatedAt()
        );
    }

    @Transactional(readOnly = true)
    public CalendarFile exportOwnedCalendar(Long id, String userEmail) {
        TripPlan trip = findOwnedEntityById(id, userEmail);
        return toCalendarFile(trip);
    }

    @Transactional(readOnly = true)
    public CalendarFile exportSharedCalendar(String shareToken) {
        TripPlan trip = findSharedEntity(shareToken);
        return toCalendarFile(trip);
    }

    private CalendarFile toCalendarFile(TripPlan trip) {
        Map<String, Object> planMap = deserializePlan(trip.getPlanPayload());
        byte[] bytes = calendarExportService.buildCalendar(trip, planMap);
        String filename = calendarExportService.buildDownloadFilename(trip);
        return new CalendarFile(filename, bytes);
    }

    private TripPlan findSharedEntity(String shareToken) {
        if (shareToken == null || shareToken.isBlank()) {
            throw new ResourceNotFoundException("Shared trip link not found or revoked");
        }
        return tripPlanRepository.findByShareToken(shareToken.trim())
                .orElseThrow(() -> new ResourceNotFoundException("Shared trip link not found or revoked"));
    }

    private String generateShareToken() {
        byte[] randomBytes = new byte[12];
        SHARE_TOKEN_RANDOM.nextBytes(randomBytes);
        return HexFormat.of().formatHex(randomBytes);
    }

    public record CalendarFile(String filename, byte[] content) {
    }

    public TripPlan findOwnedEntityById(Long id, String userEmail) {
        TripPlan trip = tripPlanRepository.findByIdWithUser(id)
                .orElseThrow(() -> new ResourceNotFoundException("Trip plan not found with id: " + id));
        if (trip.getUser() == null || !trip.getUser().getEmail().equalsIgnoreCase(userEmail.trim())) {
            throw new AccessDeniedException("You do not have access to trip plan " + id);
        }
        return trip;
    }

    public void applyReplan(
            TripPlan trip,
            Map<String, Object> newPlan,
            Map<String, Object> updatedTripParams
    ) {
        if (updatedTripParams != null) {
            Object sourceObj = updatedTripParams.get("source");
            if (sourceObj != null && !String.valueOf(sourceObj).isBlank()) {
                trip.setSource(String.valueOf(sourceObj).trim());
            }
            Object destObj = updatedTripParams.get("destination");
            if (destObj != null && !String.valueOf(destObj).isBlank()) {
                trip.setDestination(String.valueOf(destObj).trim());
            }
            Object depObj = updatedTripParams.get("departure_date");
            if (depObj != null && !String.valueOf(depObj).isBlank()) {
                trip.setDepartureDate(String.valueOf(depObj).trim());
            }
            Object budgetObj = updatedTripParams.get("budget");
            if (budgetObj instanceof Number n) {
                trip.setBudget(BigDecimal.valueOf(n.doubleValue()));
            }
            Object travelersObj = updatedTripParams.get("travelers");
            if (travelersObj instanceof Number n) {
                trip.setTravelers(n.intValue());
            }
            Object daysObj = updatedTripParams.get("days");
            if (daysObj instanceof Number n) {
                trip.setDays(n.intValue());
            }
            Object travelTypeObj = updatedTripParams.get("travel_type");
            if (travelTypeObj != null) {
                trip.setTravelType(TravelType.fromString(String.valueOf(travelTypeObj)));
            }
        }
        applyAiPlanFields(trip, newPlan);
        tripPlanRepository.save(trip);
    }

    @Transactional
    public TripPlanResponse applyReplanAndReturn(
            Long id,
            String userEmail,
            Map<String, Object> newPlan,
            Map<String, Object> updatedTripParams
    ) {
        TripPlan trip = findOwnedEntityById(id, userEmail);
        applyReplan(trip, newPlan, updatedTripParams);
        return toResponse(trip, deserializePlan(trip.getPlanPayload()));
    }

    public Map<String, Object> deserializePlan(String payload) {
        if (payload == null || payload.isBlank()) {
            return Collections.emptyMap();
        }
        try {
            return objectMapper.readValue(payload, MAP_TYPE);
        } catch (JacksonException ex) {
            return Collections.emptyMap();
        }
    }

    private User findUserByEmail(String userEmail) {
        String normalized = userEmail.trim().toLowerCase();
        return userRepository.findByEmail(normalized)
                .orElseThrow(() -> new ResourceNotFoundException("User not found: " + normalized));
    }

    private void ensureTripFeasible(Map<String, Object> aiPlan) {
        if (aiPlan == null || !Boolean.FALSE.equals(aiPlan.get("feasible"))) {
            return;
        }
        String message = aiPlan.get("message") != null
                ? String.valueOf(aiPlan.get("message"))
                : "This trip plan is not possible with the selected budget, duration, or route.";
        throw new TripNotFeasibleException(message, aiPlan);
    }

    private void applyAiPlanFields(TripPlan entity, Map<String, Object> aiPlan) {
        if (aiPlan == null) {
            return;
        }
        Object transportObj = aiPlan.get("transport");
        if (transportObj != null) {
            entity.setTransport(String.valueOf(transportObj));
        }
        Object distanceObj = aiPlan.get("distance");
        if (distanceObj instanceof Number n) {
            entity.setDistanceKm(n.doubleValue());
        }
        Object travelTypeObj = aiPlan.get("travel_type");
        if (travelTypeObj != null) {
            entity.setTravelType(TravelType.fromString(String.valueOf(travelTypeObj)));
        }
        Object departureDateObj = aiPlan.get("departure_date");
        if (departureDateObj != null && (entity.getDepartureDate() == null || entity.getDepartureDate().isBlank())) {
            entity.setDepartureDate(String.valueOf(departureDateObj));
        }
        try {
            entity.setPlanPayload(objectMapper.writeValueAsString(aiPlan));
        } catch (JacksonException ex) {
            throw new IllegalStateException("Failed to serialize AI plan payload", ex);
        }
    }

    private static String normalizeDepartureDate(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        return raw.trim();
    }

    private TripPlanResponse toResponse(TripPlan trip, Map<String, Object> planMap) {
        return new TripPlanResponse(
                trip.getId(),
                trip.getSource(),
                trip.getDestination(),
                trip.getBudget(),
                trip.getTravelers(),
                trip.getDays(),
                trip.getTravelType().toApiValue(),
                trip.getTransport(),
                trip.getDistanceKm(),
                trip.getDepartureDate(),
                trip.getShareToken(),
                planMap,
                trip.getCreatedAt()
        );
    }
}
