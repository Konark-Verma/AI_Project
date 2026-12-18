package com.travelplanner.backend;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.travelplanner.backend.entity.ChatMessage;
import com.travelplanner.backend.entity.MessageSender;
import com.travelplanner.backend.entity.TravelType;
import com.travelplanner.backend.entity.TripPlan;
import com.travelplanner.backend.entity.User;
import com.travelplanner.backend.repository.ChatMessageRepository;
import com.travelplanner.backend.repository.TripPlanRepository;
import com.travelplanner.backend.repository.UserRepository;
import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
class RepositoryPersistenceTests {

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private TripPlanRepository tripPlanRepository;

    @Autowired
    private ChatMessageRepository chatMessageRepository;

    @Test
    void persistsUserTripPlanAndChatMessages() {
        User user = userRepository.save(new User("Aarav", "aarav@example.com", "hashed-pw", "USER"));
        assertNotNull(user.getId());
        assertNotNull(user.getCreatedAt());
        assertTrue(userRepository.existsByEmail("aarav@example.com"));

        TripPlan trip = new TripPlan();
        trip.setUser(user);
        trip.setSource("Delhi");
        trip.setDestination("Mumbai");
        trip.setBudget(new BigDecimal("25000.00"));
        trip.setTravelers(2);
        trip.setDays(4);
        trip.setTravelType(TravelType.CITY);
        trip.setTransport("Train");
        trip.setDistanceKm(1400.0);
        trip.setPlanPayload("{\"transport\":\"Train\",\"route\":[\"Delhi\",\"Mumbai\"]}");
        TripPlan savedTrip = tripPlanRepository.save(trip);

        assertNotNull(savedTrip.getId());
        assertNotNull(savedTrip.getCreatedAt());

        chatMessageRepository.save(new ChatMessage(savedTrip, MessageSender.USER, "What is my budget?", false));
        chatMessageRepository.save(new ChatMessage(savedTrip, MessageSender.ASSISTANT, "Your budget is ₹25,000.", false));

        List<TripPlan> userTrips = tripPlanRepository.findByUserIdOrderByCreatedAtDesc(user.getId());
        assertEquals(1, userTrips.size());
        assertEquals("Mumbai", userTrips.get(0).getDestination());

        List<TripPlan> byDest = tripPlanRepository.findByDestinationIgnoreCaseOrderByCreatedAtDesc("mumbai");
        assertEquals(1, byDest.size());

        List<ChatMessage> history = chatMessageRepository.findByTripPlanIdOrderByCreatedAtAsc(savedTrip.getId());
        assertEquals(2, history.size());
        assertEquals(MessageSender.USER, history.get(0).getSender());
        assertEquals(MessageSender.ASSISTANT, history.get(1).getSender());
    }
}
