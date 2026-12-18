import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

AI_SERVICE_DIR = Path(__file__).resolve().parent.parent
if str(AI_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_DIR))

import app as ai_app  # noqa: E402
from intelligence.destination_finder import get_places  # noqa: E402


SAMPLE_PLAN = {
    "transport": "Train",
    "distance": 1400.0,
    "route": ["Delhi", "Mumbai"],
    "places": ["1. Gateway of India (Historical)\n   Iconic basalt arch"],
    "itinerary": ["Day 1: Depart from Delhi, travel to Mumbai."],
    "budget_plan": "Total Budget: ₹25,000\nRecommended: Train",
    "coords": [[28.61, 77.20], [19.07, 72.87]],
    "travel_type": "city",
    "weather": {"temperature": "30°C", "weather": "Clear", "humidity": "60%"},
    "flights": None,
    "train": {"price": "₹2,500 - ₹4,500", "duration_range": "16h 00m - 20h 00m"},
    "accommodation": {"average_per_night": "₹6,640", "total_for_stay": "₹26,560"},
    "currency_rate": 1.0,
}


class AiServiceTests(unittest.TestCase):
    """Contract and validation tests for the internal FastAPI AI/ML service."""

    def setUp(self) -> None:
        self.client = TestClient(ai_app.app, raise_server_exceptions=False)

    def test_health_endpoint(self) -> None:
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["service"], "ai-travel-service")
        self.assertIsInstance(body["gemini_configured"], bool)
        self.assertTrue(body["ml_model_exists"])

    def test_html_routes_removed_return_json_404(self) -> None:
        for path in ("/", "/search", "/result", "/chat"):
            response = self.client.get(path)
            self.assertEqual(response.status_code, 404)
            self.assertIn("application/json", response.headers["content-type"])

    def test_predict_transport_valid_and_invalid(self) -> None:
        response = self.client.post(
            "/ai/predict-transport",
            json={
                "distance": 1200,
                "budget": 15000,
                "travelers": 2,
                "days": 3,
                "travel_type": "city",
            },
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"transport": "Train"})

        short_flight = self.client.post(
            "/ai/predict-transport",
            json={
                "distance": 1400,
                "budget": 20000,
                "travelers": 2,
                "days": 2,
                "travel_type": "city",
            },
        )
        self.assertEqual(short_flight.status_code, 200)
        self.assertEqual(short_flight.json(), {"transport": "Flight"})

        bad = self.client.post(
            "/ai/predict-transport",
            json={
                "distance": -10,
                "budget": 0,
                "travelers": 2,
                "days": 3,
            },
        )
        self.assertEqual(bad.status_code, 422)

    @patch("app.plan_trip", return_value=SAMPLE_PLAN)
    def test_ai_plan_valid_and_alias_normalization(self, mock_plan_trip) -> None:
        response = self.client.post(
            "/ai/plan",
            json={
                "source": " Delhi ",
                "destination": " Mumbai ",
                "budget": 25000,
                "travelers": 2,
                "days": 4,
                "travelType": "state",
            },
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["transport"], "Train")
        mock_plan_trip.assert_called_once_with(
            "Delhi",
            "Mumbai",
            25000.0,
            2,
            4,
            travel_type="city",
            forced_transport=None,
            departure_date=None,
        )

    def test_ai_plan_rejects_invalid_payload(self) -> None:
        response = self.client.post(
            "/ai/plan",
            json={
                "source": "   ",
                "destination": "Mumbai",
                "budget": -500,
                "travelers": 0,
                "days": 2,
            },
        )
        self.assertEqual(response.status_code, 422)

    @patch("app.ask_gemini", side_effect=RuntimeError("GEMINI_API_KEY is not set."))
    def test_ai_chat_plan_fallback_when_gemini_unavailable(self, _mock_ask) -> None:
        response = self.client.post(
            "/ai/chat",
            json={"message": "What is my budget?", "plan": SAMPLE_PLAN},
        )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertFalse(body["replanned"])
        self.assertIn("25,000", body["reply"])

    @patch("app.generate_replan_reply", return_value="Updated budget to ₹40,000.")
    @patch("app.plan_trip", return_value=SAMPLE_PLAN)
    @patch(
        "app.detect_trip_replan_intent",
        return_value={"needs_replan": True, "changes": {"budget": 40000}},
    )
    def test_ai_chat_replan_flow(self, _mock_intent, mock_plan_trip, _mock_reply) -> None:
        response = self.client.post(
            "/ai/chat",
            json={
                "message": "Increase budget to 40000",
                "plan": SAMPLE_PLAN,
                "trip": {
                    "source": "Delhi",
                    "destination": "Mumbai",
                    "budget": 25000,
                    "travelers": 2,
                    "days": 4,
                    "travel_type": "city",
                },
            },
        )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertTrue(body["replanned"])
        self.assertEqual(body["trip"]["budget"], 40000.0)
        self.assertEqual(body["applied_changes"], {"budget": 40000})
        self.assertTrue(any(d["field"] == "Budget" for d in body["diff_items"]))
        mock_plan_trip.assert_called_once()

    @patch("app.generate_replan_reply", return_value="Updated Day 2 with street food and night markets.")
    @patch(
        "app.detect_trip_replan_intent",
        return_value={
            "needs_replan": True,
            "changes": {"itinerary_instruction": "Replace Day 2 with street food and night markets"},
            "explanation": "day edit",
        },
    )
    def test_ai_chat_day_edit_builds_diff_items_without_regenerating_route(self, _mock_intent, _mock_reply) -> None:
        plan_with_itinerary = {
            **SAMPLE_PLAN,
            "itinerary": [
                "Day 1: Arrive in Mumbai and visit Gateway of India.",
                "Day 2: Tour Elephanta Caves and museums.",
            ],
        }
        with patch("llm.gemini_chat.get_gemini_api_key", return_value=""):
            response = self.client.post(
                "/ai/chat",
                json={
                    "message": "Replace Day 2 with street food and night markets",
                    "plan": plan_with_itinerary,
                    "trip": {
                        "source": "Delhi",
                        "destination": "Mumbai",
                        "budget": 25000,
                        "travelers": 2,
                        "days": 2,
                        "travel_type": "city",
                    },
                },
            )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertTrue(body["replanned"])
        self.assertEqual(body["plan"]["itinerary"][0], "Day 1: Arrive in Mumbai and visit Gateway of India.")
        self.assertIn("street food", body["plan"]["itinerary"][1].lower())
        day2_diffs = [d for d in body["diff_items"] if d["field"] == "Day 2"]
        self.assertEqual(len(day2_diffs), 1)
        self.assertEqual(day2_diffs[0]["before"], "Day 2: Tour Elephanta Caves and museums.")
        self.assertIn("street food", day2_diffs[0]["after"].lower())

    @patch("app.generate_replan_reply", return_value="Corrected destination to Darjeeling and refreshed plan.")
    @patch("app.plan_trip", return_value={**SAMPLE_PLAN, "route": ["Kolkata", "Darjeeling"]})
    @patch(
        "app.detect_trip_replan_intent",
        return_value={
            "needs_replan": True,
            "changes": {"destination": "Darjeeling", "rerun": True},
            "explanation": "spelling fix",
        },
    )
    def test_ai_chat_fixes_destination_spelling_and_reruns(self, _mock_intent, mock_plan_trip, _mock_reply) -> None:
        response = self.client.post(
            "/ai/chat",
            json={
                "message": "i wrote wrong spelling of darjrrling so re run the travel planner",
                "plan": {**SAMPLE_PLAN, "route": ["Kolkata", "Darjrrling"]},
                "trip": {
                    "source": "Kolkata",
                    "destination": "Darjrrling",
                    "budget": 30000,
                    "travelers": 2,
                    "days": 4,
                    "travel_type": "city",
                },
            },
        )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertTrue(body["replanned"])
        self.assertEqual(body["trip"]["destination"], "Darjeeling")
        self.assertTrue(any(d["field"] == "Destination" and d["after"] == "Darjeeling" for d in body["diff_items"]))
        mock_plan_trip.assert_called_once()

    def test_ai_chat_rejects_blank_message(self) -> None:
        response = self.client.post("/ai/chat", json={"message": "   "})
        self.assertEqual(response.status_code, 422)

    @patch("intelligence.destination_finder.generate_attractions")
    def test_get_places_prefers_gemini_when_available(self, mock_gemini) -> None:
        mock_gemini.return_value = [
            {"name": "Red Fort", "description": "Historic Mughal fort.", "type": "Historical"}
        ]
        places = get_places("Delhi", "chennai")
        self.assertEqual(places[0]["name"], "Red Fort")

    @patch("intelligence.destination_finder.generate_attractions", return_value=[])
    @patch("intelligence.destination_finder.get_coordinates", return_value=(28.6139, 77.2090))
    @patch("intelligence.destination_finder.requests.get")
    def test_get_places_falls_back_to_wikipedia_and_never_uses_origin(
        self, mock_get, _mock_coords, _mock_gemini
    ) -> None:
        mock_response = mock_get.return_value
        mock_response.status_code = 200
        mock_response.json.return_value = {
            "query": {
                "pages": {
                    "1": {"title": "New Delhi", "description": "Capital city of India", "extract": ""},
                    "2": {"title": "Gandhi Smriti", "description": "Museum in New Delhi", "extract": "Historic museum."},
                    "3": {"title": "Gurdwara Bangla Sahib", "description": "Sikh temple in Delhi", "extract": "Famous gurdwara."},
                }
            }
        }
        delhi_places = get_places("Delhi", "chennai")
        names = [p["name"] for p in delhi_places]
        self.assertIn("Gandhi Smriti", names)
        self.assertIn("Gurdwara Bangla Sahib", names)
        self.assertNotIn("New Delhi", names)
        self.assertNotIn("Marina Beach", names)

    @patch("intelligence.destination_finder.generate_attractions", return_value=[])
    @patch("intelligence.destination_finder.get_coordinates", return_value=(20.5937, 78.9629))
    @patch("intelligence.destination_finder.requests.get", side_effect=RuntimeError("offline"))
    def test_get_places_offline_fallback_names_destination_only(
        self, _mock_req, _mock_coords, _mock_gemini
    ) -> None:
        places = get_places("Reykjavik", "chennai")
        self.assertTrue(all("Reykjavik" in p["name"] for p in places))
        self.assertNotIn("Marina Beach", [p["name"] for p in places])

    def test_amadeus_flight_parsing_and_missing_credentials(self) -> None:
        from services.flight_service import get_flight_prices, parse_amadeus_offers, resolve_iata_code

        self.assertEqual(resolve_iata_code("Raipur"), "RPR")
        self.assertEqual(resolve_iata_code("Mumbai"), "BOM")

        sample_amadeus = {
            "dictionaries": {"carriers": {"6E": "INDIGO", "AI": "AIR INDIA"}},
            "data": [
                {
                    "itineraries": [
                        {
                            "duration": "PT1H55M",
                            "segments": [
                                {
                                    "carrierCode": "6E",
                                    "number": "5123",
                                    "departure": {"iataCode": "RPR", "at": "2026-12-24T08:15:00"},
                                    "arrival": {"iataCode": "BOM", "at": "2026-12-24T10:10:00"},
                                }
                            ],
                        }
                    ],
                    "price": {"currency": "INR", "grandTotal": "5240.00"},
                    "travelerPricings": [
                        {"fareDetailsBySegment": [{"cabin": "ECONOMY"}]}
                    ],
                },
                {
                    "itineraries": [
                        {
                            "duration": "PT4H15M",
                            "segments": [
                                {
                                    "carrierCode": "AI",
                                    "number": "652",
                                    "departure": {"iataCode": "RPR", "at": "2026-12-24T14:20:00"},
                                    "arrival": {"iataCode": "DEL", "at": "2026-12-24T16:05:00"},
                                },
                                {
                                    "carrierCode": "AI",
                                    "number": "805",
                                    "departure": {"iataCode": "DEL", "at": "2026-12-24T17:10:00"},
                                    "arrival": {"iataCode": "BOM", "at": "2026-12-24T18:35:00"},
                                },
                            ],
                        }
                    ],
                    "price": {"currency": "INR", "grandTotal": "8900.00"},
                },
            ],
        }

        parsed = parse_amadeus_offers(sample_amadeus, "Raipur", "Mumbai", "RPR", "BOM", "2026-12-24")
        self.assertTrue(parsed["configured"])
        self.assertEqual(len(parsed["available_flights"]), 2)
        self.assertEqual(parsed["available_flights"][0]["flight_number"], "6E 5123")
        self.assertEqual(parsed["available_flights"][0]["stops_label"], "Non-stop")
        self.assertEqual(parsed["available_flights"][1]["stops_label"], "1 stop")

        with patch.dict("os.environ", {"SEARCHAPI_API_KEY": "", "AMADEUS_API_KEY": "", "AMADEUS_API_SECRET": ""}):
            unconfigured = get_flight_prices("Raipur", "Mumbai", departure_date="2026-12-25")
            self.assertFalse(unconfigured["configured"])
            self.assertEqual(unconfigured["departure_date"], "2026-12-25")
            self.assertEqual(unconfigured["available_flights"], [])

    def test_searchapi_google_flights_parsing(self) -> None:
        from services.flight_service import parse_searchapi_offers

        sample_searchapi = {
            "best_flights": [
                {
                    "flights": [
                        {
                            "departure_airport": {"id": "MAA", "time": "2027-01-15 06:30"},
                            "arrival_airport": {"id": "DEL", "time": "2027-01-15 09:20"},
                            "duration": 170,
                            "airline": "IndiGo",
                            "flight_number": "6E 2145",
                            "travel_class": "Economy",
                        }
                    ],
                    "total_duration": 170,
                    "price": 5890,
                }
            ],
            "other_flights": [
                {
                    "flights": [
                        {
                            "departure_airport": {"id": "MAA", "time": "2027-01-15 11:00"},
                            "arrival_airport": {"id": "BOM", "time": "2027-01-15 13:00"},
                            "duration": 120,
                            "airline": "Air India",
                            "flight_number": "AI 572",
                            "travel_class": "Economy",
                        },
                        {
                            "departure_airport": {"id": "BOM", "time": "2027-01-15 14:30"},
                            "arrival_airport": {"id": "DEL", "time": "2027-01-15 16:40"},
                            "duration": 130,
                            "airline": "Air India",
                            "flight_number": "AI 806",
                            "travel_class": "Economy",
                        },
                    ],
                    "total_duration": 340,
                    "price": 7450,
                }
            ],
        }

        parsed = parse_searchapi_offers(sample_searchapi, "Chennai", "Delhi", "MAA", "DEL", "2027-01-15")
        self.assertTrue(parsed["configured"])
        self.assertEqual(parsed["provider"], "Google Flights (SearchApi)")
        self.assertEqual(len(parsed["available_flights"]), 2)
        self.assertEqual(parsed["available_flights"][0]["flight_number"], "6E 2145")
        self.assertEqual(parsed["available_flights"][0]["departure_time"], "06:30")
        self.assertEqual(parsed["available_flights"][0]["stops_label"], "Non-stop")
        self.assertEqual(parsed["available_flights"][1]["stops_label"], "1 stop")
        self.assertEqual(parsed["available_flights"][0]["price_formatted"], "₹5,890")

    def test_searchapi_train_results_parsing(self) -> None:
        from services.train_service import get_train_info, parse_searchapi_trains

        sample_trains = {
            "train_results": {
                "origin": "Raipur",
                "destination": "Mumbai",
                "date": "2026-12-23",
                "trains": [
                    {
                        "formatted_duration": "20h",
                        "duration": 72000,
                        "transfers": 0,
                        "price": "₹608 - ₹2,156",
                        "extracted_price": 608,
                        "extracted_price_max": 2156,
                        "service_provider": {"name": "IRCTC"},
                        "instructions": [
                            {
                                "line": "Gitanjali Express - 12860",
                                "line_name": "Gitanjali Express -",
                                "line_number": "12860",
                                "depart_from": {"place": "Raipur Junction", "at": "2:45 AM"},
                                "arrive_at": {"place": "Chhatrapati Shivaji Maharaj Terminus", "at": "10:45 PM", "station_code": "CSMT"},
                                "stops": [{"place": "Durg"}, {"place": "Nagpur"}],
                            }
                        ],
                    }
                ],
            }
        }

        parsed = parse_searchapi_trains(sample_trains, "Raipur", "Mumbai", "2026-12-23", travelers=2)
        self.assertTrue(parsed["configured"])
        self.assertEqual(len(parsed["available_trains"]), 1)
        self.assertEqual(parsed["available_trains"][0]["train_number"], "12860")
        self.assertEqual(parsed["available_trains"][0]["train_name"], "Gitanjali Express")
        self.assertEqual(parsed["available_trains"][0]["stops_count"], 2)
        self.assertIn("₹1,216", parsed["price"])

        with patch.dict("os.environ", {"SEARCHAPI_API_KEY": ""}):
            fallback = get_train_info("Raipur", "Mumbai", 1050.0, travelers=2, departure_date="2026-12-24")
            self.assertFalse(fallback["configured"])
            self.assertEqual(fallback["available_trains"], [])

    def test_weather_and_packing_snapshot(self) -> None:
        from services.location_service import get_weather

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {
            "current": {
                "temperature_2m": 31.5,
                "apparent_temperature": 34.0,
                "relative_humidity_2m": 72,
                "wind_speed_10m": 14.2,
                "weather_code": 61,
            },
            "daily": {
                "temperature_2m_max": [33.1, 32.0],
                "temperature_2m_min": [25.4, 24.8],
                "precipitation_probability_max": [65, 20],
            },
        }
        with patch("services.location_service.requests.get", return_value=mock_resp):
            w = get_weather("Mumbai", coords=(19.07, 72.87), days=4, travel_type="city")

        self.assertEqual(w["temperature"], "31.5°C")
        self.assertEqual(w["weather"], "Light rain")
        self.assertEqual(w["humidity"], "72%")
        self.assertEqual(w["rain_chance"], "65%")
        self.assertTrue(any("umbrella" in tip.lower() for tip in w["packing_tips"]))

    @patch("app.get_places")
    def test_ai_places_endpoint_includes_tier(self, mock_get_places) -> None:
        mock_get_places.return_value = [
            {"name": "Gateway of India", "description": "Iconic arch.", "type": "Landmark", "tier": "Popular"},
            {"name": "Khotachiwadi", "description": "Heritage Portuguese-style lane.", "type": "Cultural", "tier": "Rising Niche", "why_trending": "Growing heritage walk interest."},
        ]
        response = self.client.get("/ai/places", params={"city": "Mumbai"})
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["city"], "Mumbai")
        self.assertEqual(len(body["places"]), 2)
        self.assertEqual(body["places"][1]["tier"], "Rising Niche")

    def test_feasibility_flags_unrealistic_international_and_disables_ground_modes(self) -> None:
        from intelligence.feasibility import evaluate_feasibility

        result = evaluate_feasibility(
            distance_km=6590.0,
            budget=60000.0,
            travelers=3,
            days=2,
            transport="Flight",
            travel_type="city",
            src_country="in",
            dst_country="fr",
        )
        self.assertEqual(result["status"], "unrealistic")
        self.assertTrue(result["is_international"])
        self.assertEqual(result["allowed_transports"], ["Flight"])
        self.assertIn("Train", result["disabled_transports"])
        self.assertIn("Bus", result["disabled_transports"])
        self.assertIn("Cab", result["disabled_transports"])
        self.assertGreater(result["recommended_budget"], 60000)
        self.assertGreaterEqual(result["recommended_min_days"], 5)

    def test_feasibility_accepts_realistic_domestic_route(self) -> None:
        from intelligence.feasibility import evaluate_feasibility

        result = evaluate_feasibility(
            distance_km=145.0,
            budget=15000.0,
            travelers=2,
            days=2,
            transport="Train",
            travel_type="city",
            src_country="in",
            dst_country="in",
        )
        self.assertEqual(result["status"], "feasible")
        self.assertFalse(result["is_international"])
        self.assertEqual(result["disabled_transports"], {})


if __name__ == "__main__":
    unittest.main()
