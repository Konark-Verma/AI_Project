package com.travelplanner.backend.config;

import java.nio.file.Files;
import java.nio.file.Path;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.ViewControllerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * Serves static frontend assets from the sibling frontend/ folder regardless of launch directory.
 */
@Configuration
public class FrontendResourceConfig implements WebMvcConfigurer {

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        String frontendLocation = resolveFrontendLocation();
        if (frontendLocation != null) {
            registry.addResourceHandler("/**")
                    .addResourceLocations(frontendLocation, "classpath:/static/");
        }
    }

    @Override
    public void addViewControllers(ViewControllerRegistry registry) {
        registry.addViewController("/").setViewName("forward:/index.html");
    }

    private String resolveFrontendLocation() {
        for (Path candidate : new Path[]{Path.of("frontend"), Path.of("..", "frontend")}) {
            if (Files.isDirectory(candidate)) {
                return candidate.toAbsolutePath().normalize().toUri().toString();
            }
        }
        return null;
    }
}
