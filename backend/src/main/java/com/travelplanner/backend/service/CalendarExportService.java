package com.travelplanner.backend.service;

import com.travelplanner.backend.entity.TripPlan;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * Generates RFC-5545 compliant .ics calendar files from TripPlan schedules and itineraries.
 */
@Service
public class CalendarExportService {

    private static final DateTimeFormatter ICS_DATE = DateTimeFormatter.BASIC_ISO_DATE;
    private static final DateTimeFormatter ICS_TIMESTAMP =
            DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC);

    public byte[] buildCalendar(TripPlan trip, Map<String, Object> planMap) {
        LocalDate startDate = resolveStartDate(trip.getDepartureDate());
        int totalDays = Math.max(1, trip.getDays());
        List<String> itineraryDays = extractItineraryLines(planMap);
        String dtStamp = ICS_TIMESTAMP.format(Instant.now());

        StringBuilder sb = new StringBuilder();
        appendFoldedLine(sb, "BEGIN:VCALENDAR");
        appendFoldedLine(sb, "VERSION:2.0");
        appendFoldedLine(sb, "PRODID:-//Meridian Travel Planner//EN");
        appendFoldedLine(sb, "CALSCALE:GREGORIAN");
        appendFoldedLine(sb, "METHOD:PUBLISH");
        appendFoldedLine(sb, "X-WR-CALNAME:" + escapeText("Meridian: " + trip.getSource() + " to " + trip.getDestination()));

        String commonDetails = buildTripFooter(trip, planMap);

        for (int dayIndex = 0; dayIndex < totalDays; dayIndex++) {
            int dayNumber = dayIndex + 1;
            LocalDate eventStart = startDate.plusDays(dayIndex);
            LocalDate eventEnd = eventStart.plusDays(1);

            String dayDetail = dayIndex < itineraryDays.size()
                    ? itineraryDays.get(dayIndex)
                    : buildFallbackDaySummary(trip, dayNumber, totalDays);

            String summary = dayNumber == 1
                    ? "Meridian Day 1: " + trip.getSource() + " to " + trip.getDestination()
                    : "Meridian Day " + dayNumber + ": " + trip.getDestination();

            String uidSeed = trip.getId() != null ? "trip-" + trip.getId() : UUID.randomUUID().toString();
            String description = dayDetail + "\n\n" + commonDetails;

            appendFoldedLine(sb, "BEGIN:VEVENT");
            appendFoldedLine(sb, "UID:meridian-" + uidSeed + "-day-" + dayNumber + "@meridian.travel");
            appendFoldedLine(sb, "DTSTAMP:" + dtStamp);
            appendFoldedLine(sb, "DTSTART;VALUE=DATE:" + ICS_DATE.format(eventStart));
            appendFoldedLine(sb, "DTEND;VALUE=DATE:" + ICS_DATE.format(eventEnd));
            appendFoldedLine(sb, "SUMMARY:" + escapeText(summary));
            appendFoldedLine(sb, "LOCATION:" + escapeText(trip.getDestination()));
            appendFoldedLine(sb, "DESCRIPTION:" + escapeText(description));
            appendFoldedLine(sb, "END:VEVENT");
        }

        appendFoldedLine(sb, "END:VCALENDAR");
        return sb.toString().getBytes(StandardCharsets.UTF_8);
    }

    public String buildDownloadFilename(TripPlan trip) {
        String src = slugify(trip.getSource(), "origin");
        String dest = slugify(trip.getDestination(), "destination");
        return "meridian-" + src + "-to-" + dest + ".ics";
    }

    private static LocalDate resolveStartDate(String rawDate) {
        if (rawDate != null && !rawDate.isBlank()) {
            try {
                return LocalDate.parse(rawDate.trim(), DateTimeFormatter.ISO_LOCAL_DATE);
            } catch (DateTimeParseException ignored) {
                // Fall back cleanly if date format differs.
            }
        }
        return LocalDate.now().plusDays(1);
    }

    private static List<String> extractItineraryLines(Map<String, Object> planMap) {
        List<String> lines = new ArrayList<>();
        if (planMap == null) {
            return lines;
        }
        Object raw = planMap.get("itinerary");
        if (raw instanceof List<?> items) {
            for (Object item : items) {
                if (item != null) {
                    String text = String.valueOf(item).trim();
                    if (!text.isEmpty()) {
                        lines.add(text);
                    }
                }
            }
        }
        return lines;
    }

    private static String buildFallbackDaySummary(TripPlan trip, int dayNumber, int totalDays) {
        if (dayNumber == totalDays) {
            return "Day " + dayNumber + ": Wrap up sightseeing in " + trip.getDestination()
                    + " and return toward " + trip.getSource() + ".";
        }
        return "Day " + dayNumber + ": Explore top sights and local neighborhoods in " + trip.getDestination() + ".";
    }

    private static String buildTripFooter(TripPlan trip, Map<String, Object> planMap) {
        StringBuilder details = new StringBuilder();
        details.append("Route: ").append(trip.getSource()).append(" -> ").append(trip.getDestination());
        if (trip.getTransport() != null && !trip.getTransport().isBlank()) {
            details.append("\nRecommended Transport: ").append(trip.getTransport());
        }
        if (trip.getDistanceKm() != null) {
            details.append("\nDistance: ").append(Math.round(trip.getDistanceKm())).append(" km");
        }
        details.append("\nTravelers: ").append(trip.getTravelers());
        if (trip.getBudget() != null) {
            details.append("\nTotal Budget: INR ").append(trip.getBudget().toPlainString());
        }
        if (planMap != null && planMap.get("weather") instanceof Map<?, ?> weather) {
            Object temp = weather.get("temperature");
            Object cond = weather.get("weather");
            if (temp != null && cond != null && !"N/A".equals(String.valueOf(temp))) {
                details.append("\nWeather Snapshot: ").append(temp).append(" - ").append(cond);
            }
        }
        return details.toString();
    }

    private static String slugify(String raw, String fallback) {
        if (raw == null || raw.isBlank()) {
            return fallback;
        }
        String clean = raw.trim().toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9]+", "-")
                .replaceAll("^-+|-+$", "");
        return clean.isEmpty() ? fallback : clean;
    }

    private static String escapeText(String value) {
        if (value == null) {
            return "";
        }
        return value
                .replace("\\", "\\\\")
                .replace(";", "\\;")
                .replace(",", "\\,")
                .replace("\r\n", "\\n")
                .replace("\n", "\\n")
                .replace("\r", "\\n");
    }

    /**
     * Folds long iCalendar content lines cleanly at 74 characters with CRLF + leading space.
     */
    private static void appendFoldedLine(StringBuilder sb, String line) {
        int maxLen = 74;
        if (line.length() <= maxLen) {
            sb.append(line).append("\r\n");
            return;
        }
        int idx = 0;
        boolean first = true;
        while (idx < line.length()) {
            int chunk = first ? maxLen : maxLen - 1;
            int end = Math.min(line.length(), idx + chunk);
            if (!first) {
                sb.append(' ');
            }
            sb.append(line, idx, end).append("\r\n");
            idx = end;
            first = false;
        }
    }
}
