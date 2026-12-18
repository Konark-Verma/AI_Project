import os
import re
import sys
from pathlib import Path
from typing import Any, Literal, Optional

try:
    from dotenv import load_dotenv
except ImportError:
    load_dotenv = None

BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

if load_dotenv is not None:
    load_dotenv(dotenv_path=BASE_DIR / ".env", override=True)

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator

from agents.travel_agent import plan_trip
from intelligence.destination_finder import get_places
from intelligence.transport_ml import MODEL_PATH, predict_transport
from llm.gemini_chat import (
    ask_gemini,
    detect_trip_replan_intent,
    generate_replan_reply,
    get_gemini_api_key,
    revise_itinerary_with_gemini,
)

app = FastAPI(
    title="AI Travel Planner - Internal AI/ML Service",
    description="Pure JSON microservice for ML transport prediction, trip orchestration, and Gemini LLM chat.",
    version="1.0.0",
)


def _normalize_travel_type(value: Optional[str]) -> str:
    """Normalize travel_type to 'city' or 'international' (mapping legacy 'state' to 'city')."""
    normalized = str(value or "city").strip().lower()
    if normalized == "state" or normalized not in ("city", "international"):
        return "city"
    return normalized


class PlanRequest(BaseModel):
    """Input payload for generating a complete AI travel plan."""

    model_config = ConfigDict(populate_by_name=True)

    source: str = Field(..., min_length=1, description="Starting city or location")
    destination: str = Field(..., min_length=1, description="Destination city or location")
    budget: float = Field(..., gt=0, description="Total budget in INR")
    travelers: int = Field(..., ge=1, description="Number of travelers")
    days: int = Field(..., ge=1, description="Trip duration in days")
    travel_type: str = Field(default="city", alias="travelType", description="'city' or 'international'")
    forced_transport: Optional[Literal["Flight", "Train", "Bus", "Cab"]] = Field(
        default=None,
        description="Optional transport mode override",
    )
    departure_date: Optional[str] = Field(
        default=None,
        alias="departureDate",
        description="Optional departure date in YYYY-MM-DD format",
    )

    @field_validator("source", "destination")
    @classmethod
    def _strip_non_empty(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field must not be blank.")
        return cleaned

    @field_validator("travel_type", mode="before")
    @classmethod
    def _clean_travel_type(cls, value: Any) -> str:
        return _normalize_travel_type(value)


class TransportPredictRequest(BaseModel):
    """Input payload for standalone ML/rule transport mode prediction."""

    model_config = ConfigDict(populate_by_name=True)

    distance: float = Field(..., ge=0, description="Distance in kilometers")
    budget: float = Field(..., gt=0, description="Total budget in INR")
    travelers: int = Field(..., ge=1, description="Number of travelers")
    days: int = Field(..., ge=1, description="Trip duration in days")
    travel_type: str = Field(default="city", alias="travelType", description="'city' or 'international'")

    @field_validator("travel_type", mode="before")
    @classmethod
    def _clean_travel_type(cls, value: Any) -> str:
        return _normalize_travel_type(value)


class TransportPredictResponse(BaseModel):
    """Predicted optimal transport mode."""

    transport: str


class ChatRequest(BaseModel):
    """Input payload for natural-language trip Q&A and replanning."""

    message: str = Field(..., min_length=1, description="User chat message")
    plan: Optional[dict[str, Any]] = Field(default=None, description="Existing trip plan context")
    trip: Optional[dict[str, Any]] = Field(default=None, description="Existing trip parameters")

    @field_validator("message")
    @classmethod
    def _strip_message(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Message must not be blank.")
        return cleaned


class ChatResponse(BaseModel):
    """Structured chat response returned to the Spring Boot backend."""

    reply: str
    replanned: bool = False
    plan: Optional[dict[str, Any]] = None
    previous_plan: Optional[dict[str, Any]] = None
    trip: Optional[dict[str, Any]] = None
    applied_changes: Optional[dict[str, Any]] = None
    diff_items: Optional[list[dict[str, str]]] = None


class HealthResponse(BaseModel):
    """Service readiness metadata."""

    status: str
    service: str
    gemini_configured: bool
    ml_model_exists: bool


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Guarantee callers (such as Spring Boot RestClient) always receive JSON errors."""
    return JSONResponse(
        status_code=500,
        content={"error": "internal_error", "detail": str(exc)},
    )


def extract_trip_details(message: str) -> dict[str, Any]:
    """Extract basic trip parameters from natural language when Gemini is unavailable."""
    lower = message.lower().strip()
    details: dict[str, Any] = {}

    source_destination = re.search(r"from\s+([a-zA-Z ]+?)\s+to\s+([a-zA-Z ]+?)(?:\.|,|$)", lower)
    if source_destination:
        details["source"] = source_destination.group(1).strip().title()
        details["destination"] = source_destination.group(2).strip().title()
    else:
        simple_route = re.search(r"([a-zA-Z ]+?)\s+to\s+([a-zA-Z ]+?)(?:\.|,|$)", lower)
        if simple_route:
            details["source"] = simple_route.group(1).strip().title()
            details["destination"] = simple_route.group(2).strip().title()

    days_match = re.search(r"(\d+)\s*(?:days|day)", lower)
    if days_match:
        details["days"] = int(days_match.group(1))

    travelers_match = re.search(r"(\d+)\s*(?:travelers|traveller|people|persons|guests)", lower)
    if travelers_match:
        details["travelers"] = int(travelers_match.group(1))

    budget_match = re.search(r"₹\s*([\d,]+(?:\.\d+)?)", lower) or re.search(
        r"([\d,]+(?:\.\d+)?)\s*(?:inr|rs|rupees)", lower
    )
    if budget_match:
        details["budget"] = float(budget_match.group(1).replace(",", ""))

    details["travel_type"] = "international" if "international" in lower else "city"
    return details


def normalize_trip_payload(trip: Optional[dict[str, Any]]) -> Optional[dict[str, Any]]:
    """Validate and normalize a trip dict from the caller for replanning."""
    if not trip or not isinstance(trip, dict):
        return None
    try:
        source = str(trip.get("source", "")).strip()
        destination = str(trip.get("destination", "")).strip()
        if not source or not destination:
            return None
        budget = float(trip["budget"])
        travelers = int(trip["travelers"])
        days = int(trip["days"])
        if budget <= 0 or travelers < 1 or days < 1:
            return None
        travel_type = _normalize_travel_type(trip.get("travel_type", trip.get("travelType", "city")))
        dep_date = trip.get("departure_date", trip.get("departureDate"))
        out = {
            "source": source,
            "destination": destination,
            "budget": budget,
            "travelers": travelers,
            "days": days,
            "travel_type": travel_type,
        }
        if dep_date and str(dep_date).strip():
            out["departure_date"] = str(dep_date).strip()
        return out
    except (KeyError, TypeError, ValueError):
        return None


def merge_trip_params(base: dict[str, Any], changes: Optional[dict[str, Any]]) -> dict[str, Any]:
    """Apply detected intent changes onto validated trip parameters."""
    out = dict(base)
    if not changes:
        return out
    if changes.get("source") is not None and str(changes["source"]).strip():
        out["source"] = str(changes["source"]).strip()
    if changes.get("destination") is not None and str(changes["destination"]).strip():
        out["destination"] = str(changes["destination"]).strip()
    if changes.get("departure_date") is not None and str(changes["departure_date"]).strip():
        out["departure_date"] = str(changes["departure_date"]).strip()
    if changes.get("budget") is not None:
        out["budget"] = float(changes["budget"])
    if changes.get("travelers") is not None:
        out["travelers"] = int(changes["travelers"])
    if changes.get("days") is not None:
        out["days"] = int(changes["days"])
    if changes.get("travel_type") is not None:
        out["travel_type"] = _normalize_travel_type(changes["travel_type"])
    if changes.get("transport") is not None:
        transport = str(changes["transport"]).strip().title()
        if transport in ("Flight", "Train", "Bus", "Cab"):
            out["transport"] = transport
    return out


def build_diff_items(
    old_plan: dict[str, Any],
    new_plan: dict[str, Any],
    old_trip: dict[str, Any],
    new_trip: dict[str, Any],
) -> list[dict[str, str]]:
    """Build structured Before -> After diff rows for TravelBot Action Cards."""
    diffs: list[dict[str, str]] = []

    old_src = str(old_trip.get("source") or "").strip()
    new_src = str(new_trip.get("source") or "").strip()
    if old_src and new_src and old_src != new_src:
        diffs.append({"field": "Origin", "before": old_src, "after": new_src})

    old_dst = str(old_trip.get("destination") or "").strip()
    new_dst = str(new_trip.get("destination") or "").strip()
    if old_dst and new_dst and old_dst != new_dst:
        diffs.append({"field": "Destination", "before": old_dst, "after": new_dst})

    old_dep = str(old_trip.get("departure_date") or "").strip()
    new_dep = str(new_trip.get("departure_date") or "").strip()
    if new_dep and old_dep != new_dep:
        diffs.append({"field": "Departure", "before": old_dep or "Not set", "after": new_dep})

    old_transport = str((old_plan or {}).get("transport") or "—")
    new_transport = str((new_plan or {}).get("transport") or "—")
    if old_transport != new_transport:
        diffs.append({"field": "Transport", "before": old_transport, "after": new_transport})

    try:
        old_budget = float(old_trip.get("budget", 0))
        new_budget = float(new_trip.get("budget", 0))
        if abs(old_budget - new_budget) > 0.01:
            diffs.append({
                "field": "Budget",
                "before": f"₹{round(old_budget):,}",
                "after": f"₹{round(new_budget):,}",
            })
    except (TypeError, ValueError):
        pass

    if old_trip.get("days") != new_trip.get("days"):
        diffs.append({
            "field": "Duration",
            "before": f"{old_trip.get('days')} days",
            "after": f"{new_trip.get('days')} days",
        })

    if old_trip.get("travelers") != new_trip.get("travelers"):
        diffs.append({
            "field": "Travelers",
            "before": str(old_trip.get("travelers")),
            "after": str(new_trip.get("travelers")),
        })

    old_days = [str(x).strip() for x in ((old_plan or {}).get("itinerary") or [])]
    new_days = [str(x).strip() for x in ((new_plan or {}).get("itinerary") or [])]
    max_days = max(len(old_days), len(new_days))
    for i in range(max_days):
        b = old_days[i] if i < len(old_days) else "(Not scheduled)"
        a = new_days[i] if i < len(new_days) else "(Removed)"
        if b != a:
            diffs.append({"field": f"Day {i + 1}", "before": b, "after": a})

    return diffs


def build_chat_summary(plan: dict[str, Any]) -> str:
    """Build a concise summary for chat-triggered trip generation."""
    budget_text = plan.get("budget_plan", "No budget data available.").split("\n")[0]
    summary_lines = [
        f"I created a {plan.get('travel_type', 'city').title()} travel plan from {plan['route'][0]} to {plan['route'][-1]}.",
        f"Mode: {plan.get('transport', 'N/A')}, Distance: {plan.get('distance', 'N/A')} km.",
        f"Budget guidance: {budget_text}",
        "Itinerary preview:",
    ]
    if plan.get("itinerary"):
        summary_lines.extend([f"- {item}" for item in plan["itinerary"][:3]])
    return "\n".join(summary_lines)


def format_list(items: list[Any], limit: int = 5) -> str:
    """Format a list of items into a comma-separated summary string."""
    if not items:
        return "No details available."
    return ", ".join(str(item) for item in items[:limit])


def answer_chat_question(message: str, plan: dict[str, Any]) -> str:
    """Deterministic trip Q&A fallback when Gemini is unavailable or unconfigured."""
    lower = message.lower()

    if any(token in lower for token in ["budget", "cost", "price", "expense", "spend"]):
        return plan.get("budget_plan", "Budget details are not available for this trip.")

    if any(token in lower for token in ["transport", "flight", "train", "bus", "mode"]):
        answer = f"Recommended transport: {plan.get('transport', 'N/A')}."
        if plan.get("transport") == "Flight" and plan.get("flights"):
            flights = plan["flights"]
            answer += f" Estimated price: {flights.get('price', 'N/A')}. Duration: {flights.get('duration_range', flights.get('duration', 'Varies'))}."
        elif plan.get("transport") == "Train" and plan.get("train"):
            train = plan["train"]
            answer += f" Estimated price: {train.get('price', 'N/A')}. Duration: {train.get('duration_range', 'Varies')}."
        return answer

    if any(token in lower for token in ["weather", "temperature", "rain", "sunny", "forecast"]):
        weather = plan.get("weather", {})
        if isinstance(weather, dict):
            return (
                f"Estimated weather: {weather.get('temperature', 'N/A')}, "
                f"{weather.get('weather', 'N/A')}, humidity {weather.get('humidity', 'N/A')} ."
            )
        return str(weather)

    if any(token in lower for token in ["place", "attraction", "sight", "visit", "things to do"]):
        places = plan.get("places", [])
        place_names = [p.get("name", str(p)) if isinstance(p, dict) else str(p) for p in places]
        return f"Top attractions: {format_list(place_names, limit=6)}."

    if any(token in lower for token in ["itinerary", "day", "schedule", "plan"]):
        itinerary = plan.get("itinerary") or []
        if itinerary:
            return "Trip itinerary:\n" + "\n".join(itinerary[: min(len(itinerary), 6)])
        return "I do not have itinerary details for this trip."

    if any(token in lower for token in ["route", "distance", "stop", "waypoint"]):
        route = plan.get("route", [])
        distance = plan.get("distance", "N/A")
        if route:
            return f"The route is: {' → '.join(route)}. Total distance is {distance} km."
        return "Route information is unavailable."

    if any(token in lower for token in ["visa", "documents", "passport", "exchange"]):
        if plan.get("travel_type", "city") == "international":
            return "For international travel, carry a valid passport, check visa requirements, and allow extra time for currency exchange and documentation."
        return "For city travel, carry local ID, booking confirmation, and local payment options."

    return "I can answer questions about your budget, transport, itinerary, weather, attractions, or route for this trip. Ask me something specific."


@app.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    """Check service readiness and model availability."""
    return HealthResponse(
        status="ok",
        service="ai-travel-service",
        gemini_configured=bool(get_gemini_api_key()),
        ml_model_exists=MODEL_PATH.is_file(),
    )


@app.post("/ai/predict-transport", response_model=TransportPredictResponse)
def predict_transport_endpoint(payload: TransportPredictRequest) -> TransportPredictResponse:
    """Predict optimal transport mode from distance, budget, travelers, days, and travel_type."""
    transport = predict_transport(
        payload.distance,
        payload.budget,
        payload.travelers,
        payload.days,
        payload.travel_type,
    )
    return TransportPredictResponse(transport=transport)


_PLACES_ENDPOINT_CACHE: dict[str, tuple[float, list[dict[str, Any]]]] = {}


@app.get("/ai/places")
def get_places_endpoint(city: str) -> dict[str, Any]:
    """Return expanded famous and rising-niche attractions for a destination city."""
    import time

    cleaned = (city or "").strip()
    if not cleaned:
        return {"city": "", "places": []}

    cache_key = cleaned.lower()
    cached = _PLACES_ENDPOINT_CACHE.get(cache_key)
    if cached and cached[0] > time.time():
        return {"city": cleaned, "places": cached[1]}

    places = get_places(cleaned)
    if places:
        _PLACES_ENDPOINT_CACHE[cache_key] = (time.time() + 600, places)
    return {"city": cleaned, "places": places}


@app.post("/ai/plan")
def create_plan(payload: PlanRequest) -> dict[str, Any]:
    """Generate a full AI travel plan."""
    return plan_trip(
        payload.source,
        payload.destination,
        payload.budget,
        payload.travelers,
        payload.days,
        travel_type=payload.travel_type,
        forced_transport=payload.forced_transport,
        departure_date=payload.departure_date,
    )


@app.post("/ai/chat", response_model=ChatResponse)
def chat_endpoint(payload: ChatRequest) -> ChatResponse:
    """Handle trip Q&A, replanning via Gemini intent detection, and regex fallbacks."""
    message = payload.message
    plan = payload.plan
    trip_payload = normalize_trip_payload(payload.trip)

    if plan and trip_payload:
        try:
            intent = detect_trip_replan_intent(message, plan=plan, trip_context=trip_payload)
        except Exception:
            intent = None

        if intent and intent.get("needs_replan") and intent.get("changes"):
            changes = dict(intent["changes"])
            itinerary_instruction = changes.get("itinerary_instruction")
            param_keys = ("source", "destination", "departure_date", "budget", "travelers", "days", "travel_type", "transport", "rerun")
            has_param_change = any(changes.get(k) not in (None, False, "") for k in param_keys)
            merged = merge_trip_params(trip_payload, changes)
            forced_transport = changes.get("transport")
            try:
                if has_param_change:
                    new_plan = plan_trip(
                        merged["source"],
                        merged["destination"],
                        merged["budget"],
                        merged["travelers"],
                        merged["days"],
                        travel_type=merged.get("travel_type", "city"),
                        forced_transport=forced_transport,
                        departure_date=merged.get("departure_date"),
                    )
                    if isinstance(new_plan, dict) and new_plan.get("feasible") is False:
                        f = new_plan.get("feasibility") or {}
                        reasons = f.get("reasons") or ["The requested budget or duration is not feasible."]
                        reason_lines = "\n".join(f"- {r}" for r in reasons)
                        rec_b = f.get("recommended_budget")
                        rec_d = f.get("recommended_min_days")
                        hint = (
                            f"\nRecommended minimum: ₹{round(rec_b):,} and {rec_d} days."
                            if rec_b and rec_d else ""
                        )
                        return ChatResponse(
                            reply=f"That updated trip is not possible:\n{reason_lines}{hint}",
                            replanned=False,
                        )
                else:
                    new_plan = dict(plan)
                    new_plan["itinerary"] = list(plan.get("itinerary") or [])

                if itinerary_instruction:
                    new_plan["itinerary"] = revise_itinerary_with_gemini(
                        new_plan.get("itinerary") or [],
                        itinerary_instruction,
                        merged.get("destination"),
                        merged.get("days"),
                    )

                diff_items = build_diff_items(plan, new_plan, trip_payload, merged)
                if not diff_items and changes.get("rerun"):
                    diff_items.append({
                        "field": "Plan Refresh",
                        "before": f"{trip_payload.get('source')} → {trip_payload.get('destination')}",
                        "after": f"Fresh run: {merged.get('source')} → {merged.get('destination')}",
                    })
                try:
                    reply = generate_replan_reply(message, plan, new_plan, changes)
                except Exception:
                    reply = (
                        f"Prepared a fresh plan update for {merged.get('source')} → {merged.get('destination')}. "
                        "Review the changes below and click Apply to save."
                    )
                return ChatResponse(
                    reply=reply,
                    replanned=True,
                    plan=new_plan,
                    previous_plan=plan,
                    trip=merged,
                    applied_changes=changes,
                    diff_items=diff_items,
                )
            except Exception:
                pass

    if plan:
        try:
            answer = ask_gemini(message, plan=plan)
            return ChatResponse(reply=answer)
        except Exception:
            return ChatResponse(reply=answer_chat_question(message, plan))

    try:
        answer = ask_gemini(message)
        return ChatResponse(reply=answer)
    except Exception:
        details = extract_trip_details(message)
        if (
            details.get("source")
            and details.get("destination")
            and details.get("travelers")
            and details.get("budget")
            and details.get("days")
        ):
            generated_plan = plan_trip(
                details["source"],
                details["destination"],
                details["budget"],
                details["travelers"],
                details["days"],
                travel_type=details.get("travel_type", "city"),
            )
            return ChatResponse(
                reply=build_chat_summary(generated_plan),
                plan=generated_plan,
                trip={
                    "source": details["source"],
                    "destination": details["destination"],
                    "travelers": details["travelers"],
                    "budget": details["budget"],
                    "days": details["days"],
                    "travel_type": details.get("travel_type", "city"),
                },
            )

        return ChatResponse(
            reply="I can help answer travel questions or create a travel plan. Try asking about a destination or mentioning a trip you want to plan."
        )


if __name__ == "__main__":
    import uvicorn

    host = os.environ.get("AI_SERVICE_HOST", "127.0.0.1")
    port = int(os.environ.get("AI_SERVICE_PORT", "5001"))
    uvicorn.run("app:app", host=host, port=port, reload=True)
