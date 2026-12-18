package com.travelplanner.backend.repository;

import com.travelplanner.backend.entity.TripPlan;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface TripPlanRepository extends JpaRepository<TripPlan, Long> {
    @Query("SELECT t FROM TripPlan t LEFT JOIN FETCH t.user WHERE t.id = :id")
    Optional<TripPlan> findByIdWithUser(@Param("id") Long id);

    List<TripPlan> findAllByOrderByCreatedAtDesc();

    List<TripPlan> findByUserIdOrderByCreatedAtDesc(Long userId);

    List<TripPlan> findByDestinationIgnoreCaseOrderByCreatedAtDesc(String destination);

    Optional<TripPlan> findByShareToken(String shareToken);
}
