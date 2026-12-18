import math
import re

ALL_MODES = ("Flight", "Train", "Bus", "Cab")


def _parse_rupee_amount(text):
    """Extract the first numeric INR amount from strings like '₹12,345 - ₹18,000'."""
    if text is None:
        return 0.0
    if isinstance(text, (int, float)):
        return max(0.0, float(text))
    s = str(text)
    m = re.search(r"₹\s*([0-9][0-9,]*(?:\.[0-9]+)?)", s)
    if not m:
        m = re.search(r"([0-9][0-9,]*(?:\.[0-9]+)?)", s)
    if not m:
        return 0.0
    try:
        return float(m.group(1).replace(",", ""))
    except ValueError:
        return 0.0


def _round_up(value, step):
    if value <= 0:
        return step
    return int(math.ceil(value / step) * step)


def detect_international(travel_type, distance_km, src_country=None, dst_country=None):
    """Determine if a route crosses borders even if the caller left travel_type as 'city'."""
    if str(travel_type or "").strip().lower() == "international":
        return True
    if src_country and dst_country and src_country.lower() != dst_country.lower():
        return True
    if (distance_km or 0) > 2800:
        return True
    return False


def compute_transport_eligibility(distance_km, is_international):
    """Return allowed modes and disabled mode explanations."""
    dist = float(distance_km or 0)
    allowed = []
    disabled = {}

    # Flight is generally available unless distance is ultra-short (< 100 km domestic)
    if not is_international and dist < 100:
        disabled["Flight"] = f"Route is only ~{round(dist)} km; ground travel is much faster."
    else:
        allowed.append("Flight")

    if is_international or dist > 2500:
        reason = "Not available for cross-border or ultra-long-haul international routes."
        disabled["Train"] = reason
        disabled["Bus"] = reason
        disabled["Cab"] = reason
        return allowed, disabled

    allowed.append("Train")

    if dist > 2000:
        disabled["Bus"] = f"Over ~{round(dist):,} km; choose Flight or Train instead."
    else:
        allowed.append("Bus")

    if dist > 1500:
        disabled["Cab"] = f"Too far for a practical intercity cab trip (~{round(dist):,} km)."
    else:
        allowed.append("Cab")

    return allowed, disabled


def _estimate_transport_floor(distance_km, travelers, is_international, transport, flights, train):
    """Compute a realistic minimum transport cost (INR) for the full party."""
    dist = float(distance_km or 0)
    pax = max(1, int(travelers or 1))

    if is_international or transport == "Flight":
        # Prefer live lowest fare if available
        if isinstance(flights, dict):
            offers = flights.get("available_flights")
            if isinstance(offers, list) and offers:
                fares = [_parse_rupee_amount(o.get("price_inr") or o.get("price_formatted")) for o in offers]
                valid = [f for f in fares if f > 0]
                if valid:
                    return round(min(valid))
            parsed_price = _parse_rupee_amount(flights.get("price"))
            if parsed_price > 0 and flights.get("configured"):
                return round(parsed_price)

        if is_international:
            if dist < 3000:
                per_person = 18000
            elif dist < 5500:
                per_person = 32000
            else:
                per_person = 48000
            return per_person * pax

        # Domestic flight fallback
        per_person = 3200 if dist < 800 else (4800 if dist < 1600 else 6500)
        return per_person * pax

    if transport == "Train":
        if isinstance(train, dict):
            parsed = _parse_rupee_amount(train.get("price"))
            if parsed > 0:
                return round(parsed)
        per_person = max(350, round(dist * 0.9))
        return per_person * pax

    if transport == "Bus":
        return max(300, round(dist * 1.1)) * pax

    # Cab (shared per car for up to 4 people)
    cars = max(1, math.ceil(pax / 4))
    return max(800, round(dist * 12)) * cars


def evaluate_feasibility(
    distance_km,
    budget,
    travelers,
    days,
    transport,
    travel_type="city",
    src_country=None,
    dst_country=None,
    flights=None,
    train=None,
    accommodation=None,
):
    """Evaluate budget, duration, and transport feasibility using live fares when available."""
    dist = float(distance_km or 0)
    pax = max(1, int(travelers or 1))
    num_days = max(1, int(days or 1))
    total_budget = max(0.0, float(budget or 0))

    is_international = detect_international(travel_type, dist, src_country, dst_country)
    allowed_transports, disabled_transports = compute_transport_eligibility(dist, is_international)

    effective_transport = transport if transport in allowed_transports else allowed_transports[0]
    transport_min = _estimate_transport_floor(dist, pax, is_international, effective_transport, flights, train)

    # Rooms (2 travelers per room)
    rooms = max(1, math.ceil(pax / 2))
    nights = max(1, num_days - 1) if num_days > 1 else 1
    nightly_floor = 4500 if is_international else 1800
    if isinstance(accommodation, dict) and accommodation.get("nightly_rate"):
        api_nightly = _parse_rupee_amount(accommodation.get("nightly_rate"))
        if api_nightly > 0:
            nightly_floor = max(nightly_floor * 0.6, api_nightly)
    stay_min = round(nightly_floor * rooms * nights)

    # Food + local transit floor
    daily_per_person = 2200 if is_international else 700
    food_local_min = daily_per_person * pax * num_days

    # Visa + travel insurance buffer for international trips
    visa_min = 8500 * pax if is_international else 0

    min_cost = round(transport_min + stay_min + food_local_min + visa_min)

    # Minimum practical trip duration
    if is_international:
        recommended_min_days = 5 if dist >= 4500 else 4
    elif dist >= 1800:
        recommended_min_days = 3
    elif dist >= 600 and effective_transport in ("Train", "Bus", "Cab"):
        recommended_min_days = 3
    else:
        recommended_min_days = 1

    # Recommended budget includes a 15% buffer over minimum floor for the recommended duration
    target_days = max(num_days, recommended_min_days)
    target_nights = max(1, target_days - 1) if target_days > 1 else 1
    target_stay_min = round(nightly_floor * rooms * target_nights)
    target_food_min = daily_per_person * pax * target_days
    target_min_cost = round(transport_min + target_stay_min + target_food_min + visa_min)

    step = 5000 if is_international else 1000
    recommended_budget = _round_up(target_min_cost * 1.15, step)
    if total_budget >= target_min_cost * 1.10:
        recommended_budget = int(round(total_budget))

    reasons = []
    if total_budget < min_cost * 0.85:
        pct = round((total_budget / min_cost) * 100) if min_cost > 0 else 0
        reasons.append(
            f"Budget ₹{round(total_budget):,} covers ~{pct}% of the estimated ₹{min_cost:,} minimum for {pax} traveler(s)."
        )
    elif total_budget < min_cost * 1.10:
        reasons.append(
            f"Budget ₹{round(total_budget):,} is tight compared to the estimated ₹{min_cost:,} minimum."
        )

    if num_days < recommended_min_days:
        reasons.append(
            f"{num_days} day(s) is short for a ~{round(dist):,} km trip (recommended: {recommended_min_days}+ days)."
        )

    if total_budget < min_cost * 0.85 or (is_international and num_days < 3) or (dist >= 4500 and num_days < 4):
        status = "unrealistic"
    elif total_budget < min_cost * 1.10 or num_days < recommended_min_days:
        status = "tight"
    else:
        status = "feasible"

    ratio = (total_budget / min_cost) if min_cost > 0 else 1.0
    score = int(max(5, min(100, round(min(1.0, ratio) * 75 + (25 if num_days >= recommended_min_days else 8)))))

    return {
        "status": status,
        "score": score,
        "is_international": is_international,
        "minimum_estimated_cost": min_cost,
        "recommended_budget": recommended_budget,
        "recommended_min_days": recommended_min_days,
        "allowed_transports": allowed_transports,
        "disabled_transports": disabled_transports,
        "breakdown": {
            "transport_min": transport_min,
            "visa_min": visa_min,
            "stay_min": stay_min,
            "food_local_min": food_local_min,
        },
        "reasons": reasons,
    }
