package com.travelplanner.backend;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.travelplanner.backend.client.AiServiceClient;
import com.travelplanner.backend.dto.AiChatResponse;
import com.travelplanner.backend.dto.AiHealthResponse;
import com.travelplanner.backend.dto.AiPlanRequest;
import com.travelplanner.backend.exception.AiServiceException;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class TripApiIntegrationTests {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @MockitoBean
    private AiServiceClient aiServiceClient;

    private String registerAndGetToken(String name, String email, String password) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "%s",
                                  "email": "%s",
                                  "password": "%s"
                                }
                                """.formatted(name, email, password)))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        return body.get("token").asString();
    }

    private Map<String, Object> sampleAiPlan(String transport, double distance) {
        return Map.of(
                "transport", transport,
                "distance", distance,
                "route", List.of("Delhi", "Mumbai"),
                "itinerary", List.of("Day 1: Travel from Delhi to Mumbai."),
                "travel_type", "city"
        );
    }

    @Test
    void unauthenticatedRequestsAreRejectedWithJson401() throws Exception {
        mockMvc.perform(get("/api/trips"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.status", is(401)))
                .andExpect(jsonPath("$.error", is("Unauthorized")));
    }

    @Test
    void authRegisterLoginMeDuplicateAndBadCredentials() throws Exception {
        String token = registerAndGetToken("Aarav", "aarav@example.com", "secret123");

        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Aarav 2",
                                  "email": "aarav@example.com",
                                  "password": "secret123"
                                }
                                """))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status", is(409)));

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "email": "aarav@example.com",
                                  "password": "wrongpassword"
                                }
                                """))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.status", is(401)));

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "email": "aarav@example.com",
                                  "password": "secret123"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.tokenType", is("Bearer")))
                .andExpect(jsonPath("$.user.email", is("aarav@example.com")));

        mockMvc.perform(get("/api/auth/me")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email", is("aarav@example.com")))
                .andExpect(jsonPath("$.name", is("Aarav")));
    }

    @Test
    void createListGetReplanOwnershipAndDeleteTripFlow() throws Exception {
        String ownerToken = registerAndGetToken("Owner", "owner@example.com", "secret123");
        String otherToken = registerAndGetToken("Other", "other@example.com", "secret123");

        when(aiServiceClient.generatePlan(any())).thenReturn(sampleAiPlan("Train", 1400.0));

        MvcResult createResult = mockMvc.perform(post("/api/trips")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "source": "Delhi",
                                  "destination": "Mumbai",
                                  "budget": 25000,
                                  "travelers": 2,
                                  "days": 4,
                                  "travelType": "city"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.source", is("Delhi")))
                .andExpect(jsonPath("$.destination", is("Mumbai")))
                .andExpect(jsonPath("$.transport", is("Train")))
                .andExpect(jsonPath("$.distanceKm", is(1400.0)))
                .andReturn();

        JsonNode createdJson = objectMapper.readTree(createResult.getResponse().getContentAsString());
        long tripId = createdJson.get("id").asLong();

        mockMvc.perform(get("/api/trips")
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].id", is((int) tripId)));

        mockMvc.perform(get("/api/trips")
                        .header("Authorization", "Bearer " + otherToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(0)));

        mockMvc.perform(get("/api/trips/{id}", tripId)
                        .header("Authorization", "Bearer " + otherToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.status", is(403)));

        mockMvc.perform(get("/api/trips/{id}", tripId)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.plan.transport", is("Train")));

        Map<String, Object> replannedAi = sampleAiPlan("Flight", 1400.0);
        when(aiServiceClient.chat(any())).thenReturn(new AiChatResponse(
                "Switched your trip to Flight with ₹40,000 budget.",
                true,
                replannedAi,
                sampleAiPlan("Train", 1400.0),
                Map.of("budget", 40000, "travelers", 2, "days", 4, "travel_type", "city"),
                Map.of("budget", 40000, "transport", "Flight")
        ));

        mockMvc.perform(post("/api/chat")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "tripId": %d,
                                  "message": "Increase budget to 40000 and switch to flight"
                                }
                                """.formatted(tripId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.replanned", is(true)))
                .andExpect(jsonPath("$.tripId", is((int) tripId)));

        mockMvc.perform(get("/api/trips/{id}", tripId)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.transport", is("Flight")))
                .andExpect(jsonPath("$.budget", is(40000.0)));

        mockMvc.perform(get("/api/trips/{id}/messages", tripId)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(2)))
                .andExpect(jsonPath("$[0].sender", is("USER")))
                .andExpect(jsonPath("$[1].sender", is("ASSISTANT")))
                .andExpect(jsonPath("$[1].replanned", is(true)));

        when(aiServiceClient.generatePlan(any())).thenReturn(sampleAiPlan("Train", 1400.0));
        mockMvc.perform(patch("/api/trips/{id}/transport", tripId)
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "transport": "Train"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.transport", is("Train")));

        mockMvc.perform(patch("/api/trips/{id}/transport", tripId)
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "transport": "Rocket"
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.transport").exists());

        mockMvc.perform(delete("/api/trips/{id}", tripId)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/api/trips/{id}", tripId)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.status", is(404)));
    }

    @Test
    void validationErrorsReturn400WithFieldErrors() throws Exception {
        String token = registerAndGetToken("ValUser", "val@example.com", "secret123");

        mockMvc.perform(post("/api/trips")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "source": "",
                                  "destination": "Mumbai",
                                  "budget": 0,
                                  "travelers": 0,
                                  "days": 0,
                                  "forcedTransport": "Rocket"
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status", is(400)))
                .andExpect(jsonPath("$.fieldErrors.source").exists())
                .andExpect(jsonPath("$.fieldErrors.budget").exists())
                .andExpect(jsonPath("$.fieldErrors.forcedTransport").exists());
    }

    @Test
    void aiServiceFailureReturns502BadGateway() throws Exception {
        String token = registerAndGetToken("AiErrUser", "aierr@example.com", "secret123");
        when(aiServiceClient.generatePlan(any())).thenThrow(new AiServiceException("Connection refused"));

        mockMvc.perform(post("/api/trips")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "source": "Delhi",
                                  "destination": "Mumbai",
                                  "budget": 25000,
                                  "travelers": 2,
                                  "days": 4
                                }
                                """))
                .andExpect(status().isBadGateway())
                .andExpect(jsonPath("$.status", is(502)))
                .andExpect(jsonPath("$.error", is("AI Service Unavailable")));
    }

    @Test
    void healthAndOpenApiDocsArePubliclyAccessible() throws Exception {
        when(aiServiceClient.checkHealth()).thenReturn(new AiHealthResponse("ok", "ai-travel-service", true, true));

        mockMvc.perform(get("/api/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status", is("UP")))
                .andExpect(jsonPath("$.aiService.status", is("ok")));

        when(aiServiceClient.checkHealth()).thenThrow(new AiServiceException("Timeout"));

        mockMvc.perform(get("/api/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status", is("UP")))
                .andExpect(jsonPath("$.aiService.status", is("DOWN")));

        mockMvc.perform(get("/v3/api-docs"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.openapi").exists());

        for (String asset : List.of(
                "/index.html",
                "/login.html",
                "/search.html",
                "/result.html",
                "/chat.html",
                "/static/js/api.js",
                "/static/js/script.js",
                "/static/css/style.css",
                "/static/css/login.css",
                "/static/css/search.css",
                "/static/css/result.css",
                "/static/css/chat.css"
        )) {
            mockMvc.perform(get(asset))
                    .andExpect(status().isOk());
        }
    }

    @Test
    void twoStepOtpLoginAndRegisterFlowIssuesJwtAfterVerification() throws Exception {
        // 1. Register via 2-step OTP challenge
        MvcResult regStep1 = mockMvc.perform(post("/api/auth/otp/request-register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Otp User",
                                  "email": "otpuser@example.com",
                                  "password": "secret123"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.challengeId").exists())
                .andExpect(jsonPath("$.devOtp").exists())
                .andReturn();

        JsonNode regChallenge = objectMapper.readTree(regStep1.getResponse().getContentAsString());
        String regChallengeId = regChallenge.get("challengeId").asString();
        String regOtp = regChallenge.get("devOtp").asString();

        String wrongOtp = regOtp.equals("000000") ? "111111" : "000000";

        // Wrong OTP fails with 400
        mockMvc.perform(post("/api/auth/otp/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "challengeId": "%s",
                                  "otp": "%s"
                                }
                                """.formatted(regChallengeId, wrongOtp)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error", is("Invalid OTP")));

        // Valid OTP completes registration and issues JWT
        mockMvc.perform(post("/api/auth/otp/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "challengeId": "%s",
                                  "otp": "%s"
                                }
                                """.formatted(regChallengeId, regOtp)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.token").isNotEmpty())
                .andExpect(jsonPath("$.user.email", is("otpuser@example.com")));

        // 2. Login via 2-step OTP challenge + resend
        MvcResult loginStep1 = mockMvc.perform(post("/api/auth/otp/request-login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "email": "otpuser@example.com",
                                  "password": "secret123"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.challengeId").exists())
                .andReturn();

        String loginChallengeId = objectMapper.readTree(loginStep1.getResponse().getContentAsString())
                .get("challengeId").asString();

        MvcResult resendStep = mockMvc.perform(post("/api/auth/otp/resend")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "challengeId": "%s"
                                }
                                """.formatted(loginChallengeId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.devOtp").exists())
                .andReturn();

        String freshOtp = objectMapper.readTree(resendStep.getResponse().getContentAsString())
                .get("devOtp").asString();

        mockMvc.perform(post("/api/auth/otp/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "challengeId": "%s",
                                  "otp": "%s"
                                }
                                """.formatted(loginChallengeId, freshOtp)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.token").isNotEmpty());

        // Replay of consumed challenge fails with 400
        mockMvc.perform(post("/api/auth/otp/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "challengeId": "%s",
                                  "otp": "%s"
                                }
                                """.formatted(loginChallengeId, freshOtp)))
                .andExpect(status().isBadRequest());
    }

    @Test
    void departureDateIsPersistedAndForwardedOnCreateAndTransportUpdate() throws Exception {
        String token = registerAndGetToken("Flight User", "flight@example.com", "secret123");
        when(aiServiceClient.generatePlan(any())).thenReturn(sampleAiPlan("Flight", 1400.0));

        MvcResult createResult = mockMvc.perform(post("/api/trips")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "source": "Chennai",
                                  "destination": "Delhi",
                                  "budget": 32000,
                                  "travelers": 2,
                                  "days": 4,
                                  "travelType": "city",
                                  "forcedTransport": "Flight",
                                  "departureDate": "2027-01-15"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.departureDate", is("2027-01-15")))
                .andReturn();

        long tripId = objectMapper.readTree(createResult.getResponse().getContentAsString()).get("id").asLong();

        mockMvc.perform(patch("/api/trips/{id}/transport", tripId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "transport": "Flight",
                                  "departureDate": "2027-01-22"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.transport", is("Flight")))
                .andExpect(jsonPath("$.departureDate", is("2027-01-22")));

        ArgumentCaptor<AiPlanRequest> captor = ArgumentCaptor.forClass(AiPlanRequest.class);
        verify(aiServiceClient, atLeastOnce()).generatePlan(captor.capture());
        List<AiPlanRequest> captured = captor.getAllValues();
        assertEquals("2027-01-15", captured.get(captured.size() - 2).departureDate());
        assertEquals("2027-01-22", captured.get(captured.size() - 1).departureDate());
    }

    @Test
    void shareLinkAndCalendarIcsExportSupportPublicReadOwnerRevokeAndOwnershipIsolation() throws Exception {
        String ownerToken = registerAndGetToken("Share Owner", "shareowner@example.com", "secret123");
        String otherToken = registerAndGetToken("Other User", "shareother@example.com", "secret123");
        when(aiServiceClient.generatePlan(any())).thenReturn(sampleAiPlan("Train", 1200.0));

        MvcResult createResult = mockMvc.perform(post("/api/trips")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "source": "Chennai",
                                  "destination": "Mumbai",
                                  "budget": 32000,
                                  "travelers": 2,
                                  "days": 3,
                                  "travelType": "city",
                                  "departureDate": "2027-02-10"
                                }
                                """))
                .andExpect(status().isCreated())
                .andReturn();

        long tripId = objectMapper.readTree(createResult.getResponse().getContentAsString()).get("id").asLong();

        // Non-owner cannot generate share link or export owner calendar
        mockMvc.perform(post("/api/trips/{id}/share", tripId)
                        .header("Authorization", "Bearer " + otherToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/trips/{id}/calendar.ics", tripId)
                        .header("Authorization", "Bearer " + otherToken))
                .andExpect(status().isForbidden());

        // Owner generates share link (idempotent)
        MvcResult shareResult = mockMvc.perform(post("/api/trips/{id}/share", tripId)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.shareToken").isNotEmpty())
                .andExpect(jsonPath("$.sharePath").isNotEmpty())
                .andReturn();

        String shareToken = objectMapper.readTree(shareResult.getResponse().getContentAsString())
                .get("shareToken").asString();

        mockMvc.perform(post("/api/trips/{id}/share", tripId)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.shareToken", is(shareToken)));

        // Public visitor fetches shared trip without Authorization header
        mockMvc.perform(get("/api/trips/share/{token}", shareToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.shareToken", is(shareToken)))
                .andExpect(jsonPath("$.source", is("Chennai")))
                .andExpect(jsonPath("$.destination", is("Mumbai")))
                .andExpect(jsonPath("$.id").doesNotExist());

        // Owner exports .ics calendar
        MvcResult ownerIcs = mockMvc.perform(get("/api/trips/{id}/calendar.ics", tripId)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Disposition", containsString("meridian-chennai-to-mumbai.ics")))
                .andExpect(content().contentTypeCompatibleWith("text/calendar"))
                .andReturn();

        String icsText = ownerIcs.getResponse().getContentAsString();
        assertTrue(icsText.contains("BEGIN:VCALENDAR"));
        assertTrue(icsText.contains("DTSTART;VALUE=DATE:20270210"));
        assertTrue(icsText.contains("DTSTART;VALUE=DATE:20270212"));
        assertTrue(icsText.contains("SUMMARY:Meridian Day 1: Chennai to Mumbai"));
        assertTrue(icsText.contains("END:VCALENDAR"));

        // Public visitor exports .ics calendar via share token
        mockMvc.perform(get("/api/trips/share/{token}/calendar.ics", shareToken))
                .andExpect(status().isOk())
                .andExpect(content().contentTypeCompatibleWith("text/calendar"))
                .andExpect(content().string(containsString("BEGIN:VEVENT")));

        // Owner revokes share link -> public read & calendar return 404
        mockMvc.perform(delete("/api/trips/{id}/share", tripId)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/api/trips/share/{token}", shareToken))
                .andExpect(status().isNotFound());

        mockMvc.perform(get("/api/trips/share/{token}/calendar.ics", shareToken))
                .andExpect(status().isNotFound());
    }

    @Test
    void chatPreviewDefersPersistenceUntilExplicitApplyToSavedTrip() throws Exception {
        String ownerToken = registerAndGetToken("Diff Owner", "diffowner@example.com", "secret123");
        String otherToken = registerAndGetToken("Diff Other", "diffother@example.com", "secret123");
        when(aiServiceClient.generatePlan(any())).thenReturn(sampleAiPlan("Train", 1400.0));

        MvcResult createResult = mockMvc.perform(post("/api/trips")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "source": "Delhi",
                                  "destination": "Mumbai",
                                  "budget": 25000,
                                  "travelers": 2,
                                  "days": 2,
                                  "travelType": "city"
                                }
                                """))
                .andExpect(status().isCreated())
                .andReturn();

        long tripId = objectMapper.readTree(createResult.getResponse().getContentAsString()).get("id").asLong();

        Map<String, Object> proposedPlan = sampleAiPlan("Flight", 1400.0);
        when(aiServiceClient.chat(any())).thenReturn(new AiChatResponse(
                "Here is a Flight option for ₹42,000.",
                true,
                proposedPlan,
                sampleAiPlan("Train", 1400.0),
                Map.of("budget", 42000, "travelers", 2, "days", 2, "travel_type", "city"),
                Map.of("transport", "Flight", "budget", 42000),
                List.of(Map.of("field", "Transport", "before", "Train", "after", "Flight"))
        ));

        // 1. Preview mode returns diffItems + applied=false without mutating DB
        mockMvc.perform(post("/api/chat")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "tripId": %d,
                                  "message": "Switch to flight with 42000 budget",
                                  "previewOnly": true
                                }
                                """.formatted(tripId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.replanned", is(true)))
                .andExpect(jsonPath("$.applied", is(false)))
                .andExpect(jsonPath("$.diffItems[0].field", is("Transport")))
                .andExpect(jsonPath("$.diffItems[0].before", is("Train")))
                .andExpect(jsonPath("$.diffItems[0].after", is("Flight")));

        // Persisted trip remains unchanged until Apply is called
        mockMvc.perform(get("/api/trips/{id}", tripId)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.transport", is("Train")))
                .andExpect(jsonPath("$.budget", is(25000)));

        String applyPayload = objectMapper.writeValueAsString(Map.of(
                "tripId", tripId,
                "plan", proposedPlan,
                "trip", Map.of("budget", 42000, "travelers", 2, "days", 2, "travel_type", "city"),
                "summary", "Transport"
        ));

        // 2. Non-owner cannot apply proposal
        mockMvc.perform(post("/api/chat/apply")
                        .header("Authorization", "Bearer " + otherToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(applyPayload))
                .andExpect(status().isForbidden());

        // 3. Owner applies proposal -> MySQL TripPlan updates
        mockMvc.perform(post("/api/chat/apply")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(applyPayload))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.transport", is("Flight")))
                .andExpect(jsonPath("$.budget", is(42000.0)));

        mockMvc.perform(get("/api/trips/{id}", tripId)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.transport", is("Flight")))
                .andExpect(jsonPath("$.budget", is(42000.0)));
    }

    @Test
    void applyTripFixUpdatesBudgetDaysAndEnforcesOwnership() throws Exception {
        String ownerToken = registerAndGetToken("Fix Owner", "fixowner@example.com", "secret123");
        String otherToken = registerAndGetToken("Fix Other", "fixother@example.com", "secret123");
        when(aiServiceClient.generatePlan(any())).thenReturn(sampleAiPlan("Flight", 6590.0));

        MvcResult createResult = mockMvc.perform(post("/api/trips")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "source": "Delhi",
                                  "destination": "Paris",
                                  "budget": 60000,
                                  "travelers": 3,
                                  "days": 2,
                                  "travelType": "international"
                                }
                                """))
                .andExpect(status().isCreated())
                .andReturn();

        long tripId = objectMapper.readTree(createResult.getResponse().getContentAsString()).get("id").asLong();

        mockMvc.perform(patch("/api/trips/{id}", tripId)
                        .header("Authorization", "Bearer " + otherToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "budget": 235000,
                                  "days": 5
                                }
                                """))
                .andExpect(status().isForbidden());

        mockMvc.perform(patch("/api/trips/{id}", tripId)
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "budget": 235000,
                                  "days": 5
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.budget", is(235000)))
                .andExpect(jsonPath("$.days", is(5)));
    }

    @Test
    void unrealisticTripReturns422WithReasonsAndDoesNotPersist() throws Exception {
        String token = registerAndGetToken("Block User", "blockuser@example.com", "secret123");
        when(aiServiceClient.generatePlan(any())).thenReturn(Map.of(
                "feasible", false,
                "error", "trip_not_possible",
                "message", "This trip plan is not possible with the current budget, duration, or route.",
                "feasibility", Map.of(
                        "status", "unrealistic",
                        "minimum_estimated_cost", 168000,
                        "recommended_budget", 210000,
                        "recommended_min_days", 5,
                        "reasons", List.of("Budget ₹60,000 is too low for 3 travelers."),
                        "breakdown", Map.of("transport_min", 120000, "visa_min", 25500)
                )
        ));

        mockMvc.perform(post("/api/trips")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "source": "Delhi",
                                  "destination": "Paris",
                                  "budget": 60000,
                                  "travelers": 3,
                                  "days": 2,
                                  "travelType": "city"
                                }
                                """))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.error", is("Trip Not Possible")))
                .andExpect(jsonPath("$.details.feasibility.recommended_budget", is(210000)))
                .andExpect(jsonPath("$.details.feasibility.reasons[0]").exists());

        mockMvc.perform(get("/api/trips")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(0)));
    }
}
