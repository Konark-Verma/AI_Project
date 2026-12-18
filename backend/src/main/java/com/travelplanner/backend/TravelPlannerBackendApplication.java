package com.travelplanner.backend;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class TravelPlannerBackendApplication {

	public static void main(String[] args) {
		loadDotEnvIfPresent();
		SpringApplication.run(TravelPlannerBackendApplication.class, args);
	}

	private static void loadDotEnvIfPresent() {
		for (Path candidate : List.of(Path.of("backend", ".env"), Path.of(".env"))) {
			if (!Files.isRegularFile(candidate)) {
				continue;
			}
			try {
				for (String rawLine : Files.readAllLines(candidate, StandardCharsets.UTF_8)) {
					String line = rawLine.trim();
					if (line.isEmpty() || line.startsWith("#")) {
						continue;
					}
					int eq = line.indexOf('=');
					if (eq <= 0) {
						continue;
					}
					String key = line.substring(0, eq).trim();
					String value = line.substring(eq + 1).trim();
					if ((value.startsWith("\"") && value.endsWith("\"") && value.length() >= 2)
							|| (value.startsWith("'") && value.endsWith("'") && value.length() >= 2)) {
						value = value.substring(1, value.length() - 1);
					}
					if (!key.isEmpty() && System.getenv(key) == null && System.getProperty(key) == null) {
						System.setProperty(key, value);
					}
				}
			} catch (IOException ignored) {
				// Ignore unreadable local .env files and rely on OS environment variables.
			}
			break;
		}
	}

}
