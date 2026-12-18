import math
import time
from typing import Any, Optional
import requests

from services.flight_service import _clean_env, resolve_departure_date

_TRAIN_CACHE: dict[tuple[str, str, str, int], tuple[float, dict[str, Any]]] = {}


def _fmt_rupees(value: float) -> str:
    return f"₹{int(math.ceil(max(0.0, value))):,}"


def _fmt_hours(hours: float) -> str:
    hh = int(hours)
    mm = int(round((hours - hh) * 60))
    if mm == 60:
        hh += 1
        mm = 0
    return f"{hh}h {mm:02d}m"


def _estimate_train_fallback(
    source_city: str,
    destination_city: str,
    distance_km: float,
    travelers: int,
    resolved_date: str,
    *,
    configured: bool,
    note: str,
) -> dict[str, Any]:
    distance_km = max(0.0, float(distance_km or 0.0))
    travelers = max(1, int(travelers or 1))

    avg_speed_kmph = 65.0
    duration_hours = distance_km / avg_speed_kmph if avg_speed_kmph else 0.0
    min_h = max(1.0, duration_hours * 0.85)
    max_h = max(min_h, duration_hours * 1.35)

    per_km_low = 0.90 if distance_km >= 300 else 1.10
    per_km_high = 1.80 if distance_km >= 300 else 2.20
    base_min = 120.0
    base_max = 250.0

    total_low = (base_min + (distance_km * per_km_low)) * travelers
    total_high = (base_max + (distance_km * per_km_high)) * travelers

    return {
        "price": f"{_fmt_rupees(total_low)} - {_fmt_rupees(total_high)} ({travelers} traveler{'s' if travelers != 1 else ''})",
        "duration_range": f"{_fmt_hours(min_h)} - {_fmt_hours(max_h)}",
        "recommended_class": "Sleeper / 3A (budget) or 2A (comfort)",
        "source": source_city,
        "destination": destination_city,
        "departure_date": resolved_date,
        "provider": "Estimate Fallback" if not configured else "Google Trains / IRCTC (SearchApi)",
        "configured": configured,
        "available_trains": [],
        "note": note,
    }


def parse_searchapi_trains(
    payload: dict[str, Any],
    source_city: str,
    destination_city: str,
    departure_date: str,
    travelers: int = 1,
) -> dict[str, Any]:
    """Normalize SearchApi Google Search train_results widget into Meridian's train shape."""
    tr_block = payload.get("train_results") or {}
    raw_trains = tr_block.get("trains") or []
    adults = max(1, int(travelers or 1))
    parsed: list[dict[str, Any]] = []

    for item in raw_trains:
        instructions = item.get("instructions") or []
        if not instructions:
            continue
        first_seg = instructions[0]
        last_seg = instructions[-1]

        full_line = str(first_seg.get("line") or "").strip()
        train_number = str(first_seg.get("line_number") or "").strip()
        raw_name = str(first_seg.get("line_name") or "").strip().rstrip("-").strip()
        train_name = raw_name or full_line or "Express Train"

        depart_from = first_seg.get("depart_from") or {}
        arrive_at = last_seg.get("arrive_at") or {}
        time_window = item.get("time_window") or {}

        depart_time = str(depart_from.get("at") or time_window.get("depart_at") or "--:--").replace("\u202f", " ").strip()
        arrive_time = str(arrive_at.get("at") or time_window.get("arrive_at") or "--:--").replace("\u202f", " ").strip()
        depart_station = str(depart_from.get("place") or source_city).strip()
        arrive_station = str(arrive_at.get("place") or destination_city).strip()
        arrive_code = str(arrive_at.get("station_code") or "").strip()
        if arrive_code and arrive_code not in arrive_station:
            arrive_station_label = f"{arrive_station} ({arrive_code})"
        else:
            arrive_station_label = arrive_station

        duration_str = str(item.get("formatted_duration") or "Varies").strip()
        try:
            duration_mins = int(round(float(item.get("duration") or 0) / 60))
        except (TypeError, ValueError):
            duration_mins = 0

        try:
            transfers = int(item.get("transfers") if item.get("transfers") is not None else max(0, len(instructions) - 1))
        except (TypeError, ValueError):
            transfers = 0
        stops_label = "Direct" if transfers == 0 else ("1 transfer" if transfers == 1 else f"{transfers} transfers")
        stops_count = len(first_seg.get("stops") or [])

        try:
            min_fare = float(item.get("extracted_price") or 0)
        except (TypeError, ValueError):
            min_fare = 0.0
        try:
            max_fare = float(item.get("extracted_price_max") or min_fare)
        except (TypeError, ValueError):
            max_fare = min_fare

        price_per_person = str(item.get("price") or "").strip()
        if not price_per_person and min_fare > 0:
            price_per_person = _fmt_rupees(min_fare) if min_fare == max_fare else f"{_fmt_rupees(min_fare)} - {_fmt_rupees(max_fare)}"
        if not price_per_person:
            price_per_person = "Check IRCTC"

        if min_fare > 0 and adults > 1:
            price_total = (
                _fmt_rupees(min_fare * adults)
                if min_fare == max_fare
                else f"{_fmt_rupees(min_fare * adults)} - {_fmt_rupees(max_fare * adults)}"
            )
        else:
            price_total = price_per_person

        provider = str((item.get("service_provider") or {}).get("name") or "IRCTC").strip()

        parsed.append({
            "train_number": train_number,
            "train_name": train_name,
            "departure_time": depart_time,
            "arrival_time": arrive_time,
            "departure_station": depart_station,
            "arrival_station": arrive_station_label,
            "duration": duration_str,
            "duration_minutes": duration_mins,
            "transfers": transfers,
            "stops_label": stops_label,
            "stops_count": stops_count,
            "min_price_inr": round(min_fare),
            "max_price_inr": round(max_fare),
            "price_per_person": price_per_person,
            "price_total": price_total,
            "provider": provider,
        })

    if not parsed:
        return {}

    low_fares = [t["min_price_inr"] for t in parsed if t["min_price_inr"] > 0]
    high_fares = [t["max_price_inr"] for t in parsed if t["max_price_inr"] > 0]
    if low_fares:
        min_total = min(low_fares) * adults
        max_total = max(high_fares or low_fares) * adults
        price_summary = (
            f"{_fmt_rupees(min_total)} - {_fmt_rupees(max_total)} ({adults} traveler{'s' if adults != 1 else ''})"
            if min_total != max_total
            else f"{_fmt_rupees(min_total)} ({adults} traveler{'s' if adults != 1 else ''})"
        )
    else:
        price_summary = f"Varies ({adults} traveler{'s' if adults != 1 else ''})"

    valid_durs = [t for t in parsed if t["duration_minutes"] > 0]
    if valid_durs:
        fastest = min(valid_durs, key=lambda x: x["duration_minutes"])["duration"]
        slowest = max(valid_durs, key=lambda x: x["duration_minutes"])["duration"]
        dur_range = fastest if fastest == slowest else f"{fastest} - {slowest}"
    else:
        dur_range = parsed[0]["duration"]

    resolved_widget_date = str(tr_block.get("date") or departure_date)

    return {
        "price": price_summary,
        "duration_range": dur_range,
        "recommended_class": "Sleeper / 3A (budget) or 2A (comfort)",
        "source": source_city,
        "destination": destination_city,
        "departure_date": resolved_widget_date,
        "provider": "Google Trains / IRCTC (SearchApi)",
        "configured": True,
        "available_trains": parsed,
        "note": f"Showing {len(parsed)} live train option(s) for {resolved_widget_date} ({source_city} → {destination_city}).",
    }


def get_train_info(
    source_city: str,
    destination_city: str,
    distance_km: float,
    travelers: int = 1,
    departure_date: Optional[str] = None,
) -> dict[str, Any]:
    """Fetch live trains running on departure_date via SearchApi, with distance estimate fallback."""
    resolved_date = resolve_departure_date(departure_date, fallback_days=7)
    adults = max(1, int(travelers or 1))
    cache_key = (source_city.strip().lower(), destination_city.strip().lower(), resolved_date, adults)

    cached = _TRAIN_CACHE.get(cache_key)
    if cached and cached[0] > time.time():
        return cached[1]

    searchapi_key = _clean_env("SEARCHAPI_API_KEY")
    if not searchapi_key:
        return _estimate_train_fallback(
            source_city,
            destination_city,
            distance_km,
            adults,
            resolved_date,
            configured=False,
            note="Add SEARCHAPI_API_KEY in ai-service/.env to fetch live trains for the selected date.",
        )

    try:
        resp = requests.get(
            "https://www.searchapi.io/api/v1/search",
            params={
                "engine": "google",
                "q": f"trains from {source_city} to {destination_city} on {resolved_date}",
                "gl": "in",
                "api_key": searchapi_key,
            },
            timeout=18,
        )
        if resp.status_code == 200:
            parsed = parse_searchapi_trains(
                resp.json(),
                source_city=source_city,
                destination_city=destination_city,
                departure_date=resolved_date,
                travelers=adults,
            )
            if parsed and parsed.get("available_trains"):
                _TRAIN_CACHE[cache_key] = (time.time() + 300, parsed)
                return parsed
            return _estimate_train_fallback(
                source_city,
                destination_city,
                distance_km,
                adults,
                resolved_date,
                configured=True,
                note=f"No direct live train schedule returned for {source_city} → {destination_city} on {resolved_date}. Check IRCTC / RailYatri or try another date.",
            )
        print(f"SearchApi google trains error ({resp.status_code}): {resp.text[:300]}")
    except Exception as exc:
        print(f"SearchApi google trains request error: {exc}")

    return _estimate_train_fallback(
        source_city,
        destination_city,
        distance_km,
        adults,
        resolved_date,
        configured=True,
        note=f"Live train lookup for {source_city} → {destination_city} on {resolved_date} did not complete. Showing distance estimate.",
    )
