package com.travelplanner.backend.config;

import io.swagger.v3.oas.annotations.OpenAPIDefinition;
import io.swagger.v3.oas.annotations.enums.SecuritySchemeType;
import io.swagger.v3.oas.annotations.info.Info;
import io.swagger.v3.oas.annotations.security.SecurityScheme;
import org.springframework.context.annotation.Configuration;

/**
 * Configures Swagger/OpenAPI metadata and JWT Bearer authorization support.
 */
@Configuration
@OpenAPIDefinition(
        info = @Info(
                title = "AI Travel Planner Backend API",
                version = "1.0.0",
                description = "Spring Boot REST API with JWT authentication, MySQL persistence, and Python AI/ML integration."
        )
)
@SecurityScheme(
        name = "bearerAuth",
        type = SecuritySchemeType.HTTP,
        scheme = "bearer",
        bearerFormat = "JWT"
)
public class OpenApiConfig {
}
