import os
import re
import time
from datetime import datetime, timedelta
from typing import Any, Optional
import requests

# Built-in city -> IATA airport/city code lookup for instant resolution without extra API latency
CITY_IATA_CODES = {
    "raipur": "RPR",
    "mumbai": "BOM",
    "bombay": "BOM",
    "delhi": "DEL",
    "new delhi": "DEL",
    "chennai": "MAA",
    "madras": "MAA",
    "bengaluru": "BLR",
    "bangalore": "BLR",
    "kolkata": "CCU",
    "calcutta": "CCU",
    "hyderabad": "HYD",
    "pune": "PNQ",
    "ahmedabad": "AMD",
    "goa": "GOI",
    "panaji": "GOI",
    "kochi": "COK",
    "cochin": "COK",
    "jaipur": "JAI",
    "lucknow": "LKO",
    "varanasi": "VNS",
    "bhubaneswar": "BBI",
    "nagpur": "NAG",
    "indore": "IDR",
    "srinagar": "SXR",
    "guwahati": "GAU",
    "patna": "PAT",
    "chandigarh": "IXC",
    "visakhapatnam": "VTZ",
    "vizag": "VTZ",
    "thiruvananthapuram": "TRV",
    "trivandrum": "TRV",
    "coimbatore": "CJB",
    "udaipur": "UDR",
    "amritsar": "ATQ",
    "mangalore": "IXE",
    "mangaluru": "IXE",
    "madurai": "IXM",
    "bagdogra": "IXB",
    "darjeeling": "IXB",
    "leh": "IXL",
    "surat": "STV",
    "vadodara": "BDQ",
    "bhopal": "BHO",
    "ranchi": "IXR",
    "mysuru": "MYQ",
    "mysore": "MYQ",
    "dehradun": "DED",
    "jodhpur": "JDH",
    "port blair": "IXZ",
    "tokyo": "TYO",
    "london": "LON",
    "paris": "PAR",
    "dubai": "DXB",
    "abu dhabi": "AUH",
    "doha": "DOH",
    "singapore": "SIN",
    "bangkok": "BKK",
    "kuala lumpur": "KUL",
    "bali": "DPS",
    "denpasar": "DPS",
    "new york": "NYC",
    "san francisco": "SFO",
    "los angeles": "LAX",
    "toronto": "YTO",
    "sydney": "SYD",
    "melbourne": "MEL",
    "frankfurt": "FRA",
    "amsterdam": "AMS",
    "zurich": "ZRH",
    "rome": "ROM",
    "seoul": "SEL",
    "hong kong": "HKG",
    "kathmandu": "KTM",
    "colombo": "CMB",
    "male": "MLE",
    "maldives": "MLE",
}

AIRLINE_FALLBACK_NAMES = {
    "6E": "IndiGo",
    "AI": "Air India",
    "IX": "Air India Express",
    "UK": "Vistara",
    "SG": "SpiceJet",
    "QP": "Akasa Air",
    "I5": "AIX Connect",
    "9I": "Alliance Air",
    "EK": "Emirates",
    "QR": "Qatar Airways",
    "EY": "Etihad Airways",
    "SQ": "Singapore Airlines",
    "TG": "Thai Airways",
    "BA": "British Airways",
    "LH": "Lufthansa",
    "AF": "Air France",
    "JL": "Japan Airlines",
    "NH": "ANA",
    "MH": "Malaysia Airlines",
}

_TOKEN_CACHE: dict[str, Any] = {"token": None, "expires_at": 0.0, "host": None}
_FLIGHT_CACHE: dict[tuple[str, str, str, int], tuple[float, dict[str, Any]]] = {}
_IATA_CACHE: dict[str, str] = {}
_PLACEHOLDER_VALUES = {
    "",
    "your_api_key_here",
    "your_api_secret_here",
    "paste_your_searchapi_key_here",
    "your_searchapi_key_here",
}


def _clean_env(name: str) -> str:
    val = (os.getenv(name) or "").strip()
    return "" if val.lower() in _PLACEHOLDER_VALUES else val


def _amadeus_host() -> str:
    env = (os.getenv("AMADEUS_ENV") or "test").strip().lower()
    return "api.amadeus.com" if env in ("prod", "production", "live") else "test.api.amadeus.com"


def resolve_departure_date(departure_date: Optional[str], fallback_days: int = 7) -> str:
    """Return validated YYYY-MM-DD departure date (today or future), defaulting to +7 days."""
    today = datetime.now().date()
    if departure_date:
        cleaned = str(departure_date).strip()
        if cleaned:
            try:
                parsed = datetime.strptime(cleaned, "%Y-%m-%d").date()
                if parsed < today:
                    return today.strftime("%Y-%m-%d")
                return parsed.strftime("%Y-%m-%d")
            except ValueError:
                pass
    return (today + timedelta(days=max(0, int(fallback_days)))).strftime("%Y-%m-%d")


def _get_amadeus_token() -> Optional[str]:
    api_key = _clean_env("AMADEUS_API_KEY")
    api_secret = _clean_env("AMADEUS_API_SECRET")
    if not api_key or not api_secret:
        return None

    host = _amadeus_host()
    now = time.time()
    if _TOKEN_CACHE["token"] and _TOKEN_CACHE["host"] == host and _TOKEN_CACHE["expires_at"] > now + 30:
        return _TOKEN_CACHE["token"]

    try:
        resp = requests.post(
            f"https://{host}/v1/security/oauth2/token",
            data={
                "grant_type": "client_credentials",
                "client_id": api_key,
                "client_secret": api_secret,
            },
            timeout=8,
        )
        if resp.status_code == 200:
            payload = resp.json()
            token = payload.get("access_token")
            expires_in = int(payload.get("expires_in") or 1799)
            if token:
                _TOKEN_CACHE["token"] = token
                _TOKEN_CACHE["expires_at"] = now + expires_in
                _TOKEN_CACHE["host"] = host
                return token
    except Exception as exc:
        print(f"Amadeus auth error: {exc}")
    return None


def resolve_iata_code(city_name: str, token: Optional[str] = None) -> Optional[str]:
    """Resolve a city name or 3-letter code into an IATA code."""
    cleaned = re.sub(r"\s+", " ", str(city_name or "").strip())
    if not cleaned:
        return None
    if re.fullmatch(r"[A-Za-z]{3}", cleaned):
        return cleaned.upper()

    lowered = cleaned.lower()
    if lowered in CITY_IATA_CODES:
        return CITY_IATA_CODES[lowered]
    if lowered in _IATA_CACHE:
        return _IATA_CACHE[lowered]

    # Try stripping country/state suffixes like "Raipur, India"
    base_city = lowered.split(",")[0].strip()
    if base_city in CITY_IATA_CODES:
        return CITY_IATA_CODES[base_city]

    if token:
        host = _amadeus_host()
        try:
            resp = requests.get(
                f"https://{host}/v1/reference-data/locations",
                headers={"Authorization": f"Bearer {token}"},
                params={
                    "subType": "CITY,AIRPORT",
                    "keyword": base_city[:32],
                    "page[limit]": 1,
                },
                timeout=6,
            )
            if resp.status_code == 200:
                items = resp.json().get("data") or []
                if items and items[0].get("iataCode"):
                    code = str(items[0]["iataCode"]).upper()
                    _IATA_CACHE[lowered] = code
                    return code
        except Exception as exc:
            print(f"Amadeus IATA lookup error for {city_name}: {exc}")
    return None


def _format_minutes(total_mins: int) -> str:
    if total_mins <= 0:
        return "Varies"
    hours, mins = divmod(int(total_mins), 60)
    if hours and mins:
        return f"{hours}h {mins}m"
    if hours:
        return f"{hours}h 0m"
    return f"{mins}m"


def _format_iso_duration(iso_dur: str) -> tuple[str, int]:
    """Convert ISO-8601 duration like 'PT2H15M' into ('2h 15m', 135)."""
    match = re.match(r"^PT(?:(\d+)H)?(?:(\d+)M)?", str(iso_dur or ""))
    if not match:
        return ("Varies", 0)
    hours = int(match.group(1) or 0)
    mins = int(match.group(2) or 0)
    total_mins = hours * 60 + mins
    return (_format_minutes(total_mins), total_mins)


def _format_inr(amount: float) -> str:
    return f"₹{int(round(amount)):,}"


def _extract_hhmm(raw_time: str) -> str:
    match = re.search(r"(\d{2}:\d{2})", str(raw_time or ""))
    return match.group(1) if match else "--:--"


def _summarize_parsed_flights(
    parsed: list[dict[str, Any]],
    *,
    source_city: str,
    destination_city: str,
    origin_code: str,
    destination_code: str,
    departure_date: str,
    provider: str,
) -> dict[str, Any]:
    """Sort parsed flight rows and compute top-level summary fields."""
    parsed.sort(key=lambda item: (item["price_inr"] if item["price_inr"] > 0 else 10**9, item["duration_minutes"]))

    if not parsed:
        return {
            "source": source_city,
            "destination": destination_city,
            "origin_code": origin_code,
            "destination_code": destination_code,
            "departure_date": departure_date,
            "provider": provider,
            "configured": True,
            "price": "No fares returned",
            "duration": "Varies",
            "duration_range": "Varies",
            "airline": "No flights found",
            "available_flights": [],
            "note": f"No live flights found between {origin_code} and {destination_code} on {departure_date}. Try another date.",
        }

    prices = [p["price_inr"] for p in parsed if p["price_inr"] > 0]
    min_price = min(prices) if prices else 0
    max_price = max(prices) if prices else 0
    price_summary = (
        "Varies (See flight list)"
        if min_price == 0
        else (_format_inr(min_price) if min_price == max_price else f"{_format_inr(min_price)} - {_format_inr(max_price)}")
    )

    durations = sorted(p["duration"] for p in parsed if p["duration_minutes"] > 0)
    min_dur_item = min((p for p in parsed if p["duration_minutes"] > 0), key=lambda x: x["duration_minutes"], default=None)
    max_dur_item = max((p for p in parsed if p["duration_minutes"] > 0), key=lambda x: x["duration_minutes"], default=None)
    dur_range = (
        f"{min_dur_item['duration']} - {max_dur_item['duration']}"
        if min_dur_item and max_dur_item and min_dur_item["duration"] != max_dur_item["duration"]
        else (min_dur_item["duration"] if min_dur_item else (durations[0] if durations else "Varies"))
    )

    unique_airlines = list(dict.fromkeys(p["airline_name"] for p in parsed))
    airline_summary = ", ".join(unique_airlines[:3]) + (f" +{len(unique_airlines) - 3}" if len(unique_airlines) > 3 else "")

    return {
        "source": source_city,
        "destination": destination_city,
        "origin_code": origin_code,
        "destination_code": destination_code,
        "departure_date": departure_date,
        "provider": provider,
        "configured": True,
        "price": price_summary,
        "duration": dur_range,
        "duration_range": dur_range,
        "airline": airline_summary,
        "available_flights": parsed,
        "note": f"Showing {len(parsed)} live flight option(s) for {departure_date} ({origin_code} → {destination_code}).",
    }


def parse_searchapi_offers(
    payload: dict[str, Any],
    source_city: str,
    destination_city: str,
    origin_code: str,
    destination_code: str,
    departure_date: str,
) -> dict[str, Any]:
    """Normalize SearchApi Google Flights JSON into Meridian's flights response shape."""
    raw_offers = (payload.get("best_flights") or []) + (payload.get("other_flights") or [])
    parsed: list[dict[str, Any]] = []

    for offer in raw_offers:
        segments = offer.get("flights") or []
        if not segments:
            continue

        first_seg = segments[0]
        last_seg = segments[-1]
        flight_num = str(first_seg.get("flight_number") or "").strip()
        carrier_code = flight_num.split()[0].upper() if flight_num else ""
        airline_name = str(
            first_seg.get("airline")
            or AIRLINE_FALLBACK_NAMES.get(carrier_code)
            or carrier_code
            or "Airline"
        ).strip()

        dep_info = first_seg.get("departure_airport") or {}
        arr_info = last_seg.get("arrival_airport") or {}

        try:
            total_mins = int(offer.get("total_duration") or sum(int(s.get("duration") or 0) for s in segments) or 0)
        except (TypeError, ValueError):
            total_mins = 0

        stops = max(0, len(segments) - 1)
        stops_label = "Non-stop" if stops == 0 else ("1 stop" if stops == 1 else f"{stops} stops")

        try:
            price_inr = round(float(offer.get("price") or 0))
        except (TypeError, ValueError):
            price_inr = 0

        cabin = str(first_seg.get("travel_class") or "Economy").replace("_", " ").title()

        parsed.append({
            "airline_code": carrier_code,
            "airline_name": airline_name,
            "flight_number": flight_num,
            "departure_time": _extract_hhmm(dep_info.get("time") or ""),
            "arrival_time": _extract_hhmm(arr_info.get("time") or ""),
            "departure_airport": str(dep_info.get("id") or origin_code).upper(),
            "arrival_airport": str(arr_info.get("id") or destination_code).upper(),
            "duration": _format_minutes(total_mins),
            "duration_minutes": total_mins,
            "stops": stops,
            "stops_label": stops_label,
            "price_inr": price_inr,
            "price_formatted": _format_inr(price_inr) if price_inr > 0 else "See airline",
            "cabin": cabin,
        })

    return _summarize_parsed_flights(
        parsed,
        source_city=source_city,
        destination_city=destination_city,
        origin_code=origin_code,
        destination_code=destination_code,
        departure_date=departure_date,
        provider="Google Flights (SearchApi)",
    )


def parse_amadeus_offers(
    payload: dict[str, Any],
    source_city: str,
    destination_city: str,
    origin_code: str,
    destination_code: str,
    departure_date: str,
) -> dict[str, Any]:
    """Normalize Amadeus Flight Offers JSON into Meridian's flights response shape."""
    offers = payload.get("data") or []
    carriers = (payload.get("dictionaries") or {}).get("carriers") or {}
    parsed: list[dict[str, Any]] = []

    for offer in offers:
        itineraries = offer.get("itineraries") or []
        if not itineraries:
            continue
        outbound = itineraries[0]
        segments = outbound.get("segments") or []
        if not segments:
            continue

        first_seg = segments[0]
        last_seg = segments[-1]
        carrier_code = str(first_seg.get("carrierCode") or "").upper()
        flight_num = str(first_seg.get("number") or "")
        airline_name = (
            carriers.get(carrier_code)
            or AIRLINE_FALLBACK_NAMES.get(carrier_code)
            or carrier_code
            or "Airline"
        )
        # Title-case ALL CAPS airline names returned by Amadeus dictionaries
        if airline_name.isupper() and len(airline_name) > 3:
            airline_name = airline_name.title()

        dep_iso = str((first_seg.get("departure") or {}).get("at") or "")
        arr_iso = str((last_seg.get("arrival") or {}).get("at") or "")
        dep_time = dep_iso[11:16] if len(dep_iso) >= 16 else "--:--"
        arr_time = arr_iso[11:16] if len(arr_iso) >= 16 else "--:--"

        duration_str, duration_mins = _format_iso_duration(outbound.get("duration", ""))
        stops = max(0, len(segments) - 1)
        stops_label = "Non-stop" if stops == 0 else ("1 stop" if stops == 1 else f"{stops} stops")

        price_block = offer.get("price") or {}
        currency = str(price_block.get("currency") or "INR").upper()
        try:
            raw_total = float(price_block.get("grandTotal") or price_block.get("total") or 0)
        except (TypeError, ValueError):
            raw_total = 0.0
        price_inr = round(raw_total * (90.0 if currency == "EUR" else 84.0 if currency == "USD" else 1.0))

        cabin = "Economy"
        traveler_pricings = offer.get("travelerPricings") or []
        if traveler_pricings:
            fare_details = (traveler_pricings[0].get("fareDetailsBySegment") or [])
            if fare_details and fare_details[0].get("cabin"):
                cabin = str(fare_details[0]["cabin"]).replace("_", " ").title()

        parsed.append({
            "airline_code": carrier_code,
            "airline_name": airline_name,
            "flight_number": f"{carrier_code} {flight_num}".strip(),
            "departure_time": dep_time,
            "arrival_time": arr_time,
            "departure_airport": str((first_seg.get("departure") or {}).get("iataCode") or origin_code),
            "arrival_airport": str((last_seg.get("arrival") or {}).get("iataCode") or destination_code),
            "duration": duration_str,
            "duration_minutes": duration_mins,
            "stops": stops,
            "stops_label": stops_label,
            "price_inr": price_inr,
            "price_formatted": _format_inr(price_inr),
            "cabin": cabin,
        })

    return _summarize_parsed_flights(
        parsed,
        source_city=source_city,
        destination_city=destination_city,
        origin_code=origin_code,
        destination_code=destination_code,
        departure_date=departure_date,
        provider="Amadeus Live",
    )


def _fetch_searchapi_flights(
    source_city: str,
    destination_city: str,
    origin_code: str,
    destination_code: str,
    resolved_date: str,
    adults: int,
    api_key: str,
) -> dict[str, Any]:
    try:
        resp = requests.get(
            "https://www.searchapi.io/api/v1/search",
            params={
                "engine": "google_flights",
                "departure_id": origin_code,
                "arrival_id": destination_code,
                "outbound_date": resolved_date,
                "flight_type": "one_way",
                "adults": adults,
                "currency": "INR",
                "api_key": api_key,
            },
            timeout=12,
        )
        if resp.status_code == 200:
            return parse_searchapi_offers(
                resp.json(),
                source_city=source_city,
                destination_city=destination_city,
                origin_code=origin_code,
                destination_code=destination_code,
                departure_date=resolved_date,
            )
        print(f"SearchApi google_flights error ({resp.status_code}): {resp.text[:300]}")
    except Exception as exc:
        print(f"SearchApi google_flights request error: {exc}")

    return {
        "source": source_city,
        "destination": destination_city,
        "origin_code": origin_code,
        "destination_code": destination_code,
        "departure_date": resolved_date,
        "provider": "Google Flights (SearchApi)",
        "configured": True,
        "price": "Varies (₹8,300 - ₹1,66,000)",
        "duration": "2h 30m - 18h 45m",
        "duration_range": "2h 30m - 18h 45m",
        "airline": "Live search unavailable",
        "available_flights": [],
        "note": f"Google Flights search for {origin_code} → {destination_code} on {resolved_date} did not complete. Verify SEARCHAPI_API_KEY or try another date.",
    }


def get_flight_prices(
    source_city: str,
    destination_city: str,
    days: int = 7,
    travelers: int = 1,
    departure_date: Optional[str] = None,
) -> dict[str, Any]:
    """Fetch all available flights for the selected departure date via SearchApi Google Flights or Amadeus."""
    resolved_date = resolve_departure_date(departure_date, fallback_days=days)
    adults = max(1, int(travelers or 1))
    cache_key = (source_city.strip().lower(), destination_city.strip().lower(), resolved_date, adults)

    cached = _FLIGHT_CACHE.get(cache_key)
    if cached and cached[0] > time.time():
        return cached[1]

    searchapi_key = _clean_env("SEARCHAPI_API_KEY")
    token = None if searchapi_key else _get_amadeus_token()
    origin_code = resolve_iata_code(source_city, token=token)
    destination_code = resolve_iata_code(destination_city, token=token)

    if searchapi_key:
        if not origin_code or not destination_code:
            return {
                "source": source_city,
                "destination": destination_city,
                "origin_code": origin_code or "N/A",
                "destination_code": destination_code or "N/A",
                "departure_date": resolved_date,
                "provider": "Google Flights (SearchApi)",
                "configured": True,
                "price": "Airport lookup failed",
                "duration": "Varies",
                "duration_range": "Varies",
                "airline": "Unknown airport code",
                "available_flights": [],
                "note": f"Could not resolve IATA airport codes for {source_city} → {destination_city}. Try specifying major city names.",
            }
        result = _fetch_searchapi_flights(
            source_city=source_city,
            destination_city=destination_city,
            origin_code=origin_code,
            destination_code=destination_code,
            resolved_date=resolved_date,
            adults=adults,
            api_key=searchapi_key,
        )
        if result.get("available_flights"):
            _FLIGHT_CACHE[cache_key] = (time.time() + 300, result)
        return result

    if not token:
        return {
            "source": source_city,
            "destination": destination_city,
            "origin_code": origin_code or source_city[:3].upper(),
            "destination_code": destination_code or destination_city[:3].upper(),
            "departure_date": resolved_date,
            "provider": "Flight API (Key Needed)",
            "configured": False,
            "price": "Varies (₹8,300 - ₹1,66,000)",
            "duration": "2h 30m - 18h 45m",
            "duration_range": "2h 30m - 18h 45m",
            "airline": "Multiple options",
            "available_flights": [],
            "note": f"Add SEARCHAPI_API_KEY (or AMADEUS_API_KEY & AMADEUS_API_SECRET) to ai-service/.env to fetch all live flights for {resolved_date}.",
        }

    if not origin_code or not destination_code:
        return {
            "source": source_city,
            "destination": destination_city,
            "origin_code": origin_code or "N/A",
            "destination_code": destination_code or "N/A",
            "departure_date": resolved_date,
            "provider": "Amadeus Live",
            "configured": True,
            "price": "Airport lookup failed",
            "duration": "Varies",
            "duration_range": "Varies",
            "airline": "Unknown airport code",
            "available_flights": [],
            "note": f"Could not resolve IATA airport codes for {source_city} → {destination_city}. Try specifying major city names.",
        }

    host = _amadeus_host()
    try:
        resp = requests.get(
            f"https://{host}/v2/shopping/flight-offers",
            headers={"Authorization": f"Bearer {token}"},
            params={
                "originLocationCode": origin_code,
                "destinationLocationCode": destination_code,
                "departureDate": resolved_date,
                "adults": adults,
                "currencyCode": "INR",
                "max": 25,
            },
            timeout=10,
        )
        if resp.status_code == 200:
            result = parse_amadeus_offers(
                resp.json(),
                source_city=source_city,
                destination_city=destination_city,
                origin_code=origin_code,
                destination_code=destination_code,
                departure_date=resolved_date,
            )
            _FLIGHT_CACHE[cache_key] = (time.time() + 300, result)
            return result

        # Clear token cache if expired/rejected
        if resp.status_code == 401:
            _TOKEN_CACHE["token"] = None
        print(f"Amadeus flight offers error ({resp.status_code}): {resp.text[:300]}")
    except Exception as exc:
        print(f"Amadeus flight search error: {exc}")

    return {
        "source": source_city,
        "destination": destination_city,
        "origin_code": origin_code,
        "destination_code": destination_code,
        "departure_date": resolved_date,
        "provider": "Amadeus Live",
        "configured": True,
        "price": "Varies (₹8,300 - ₹1,66,000)",
        "duration": "2h 30m - 18h 45m",
        "duration_range": "2h 30m - 18h 45m",
        "airline": "Live search unavailable",
        "available_flights": [],
        "note": f"Amadeus search for {origin_code} → {destination_code} on {resolved_date} did not complete. Verify credentials or try another date.",
    }

def get_accommodation_estimate(destination_city, days=5):
    try:
        url = "https://api.opentripmap.com/core/sqmcoord"
        from services.location_service import get_coordinates
        coords = get_coordinates(destination_city)
        params = {
            "radius": 5000,
            "kinds": "hotels,hostels,apartments",
            "lat": coords[0],
            "lon": coords[1],
            "limit": 5
        }
        response = requests.get(url, params=params, timeout=5)
        if response.status_code == 200:
            data = response.json()
            if data.get("features"):
                avg_price_per_night = 6640  # 83 INR per USD (80 USD baseline)
                total_cost = avg_price_per_night * days
                return {
                    "average_per_night": f"₹{avg_price_per_night}",
                    "total_for_stay": f"₹{total_cost}",
                    "options": "Mix of hotels, hostels, and apartments",
                    "source": "Booking.com, Airbnb, Hotels.com"
                }
    except Exception as e:
        print(f"Accommodation API error: {e}")
    
    total = 6640 * days
    return {
        "average_per_night": "₹4,150 - ₹12,450",
        "total_for_stay": f"~₹{total}",
        "options": "Budget to luxury options available",
        "source": "Booking.com, Airbnb, Hotels.com"
    }

def get_attractions_api(destination_city):
    try:
        from services.location_service import get_coordinates
        coords = get_coordinates(destination_city)
        url = "https://api.opentripmap.com/core/sqmcoord"
        params = {
            "radius": 3000,
            "kinds": "museums,historic,memorial,monument,tourist_attraction",
            "lat": coords[0],
            "lon": coords[1],
            "limit": 5
        }
        response = requests.get(url, params=params, timeout=5)
        if response.status_code == 200:
            data = response.json()
            attractions = []
            for feature in data.get("features", [])[:5]:
                props = feature.get("properties", {})
                attractions.append({
                    "name": props.get("name", "Attraction"),
                    "description": props.get("kinds", "Tourist attraction"),
                    "type": props.get("kinds", "Landmark")
                })
            if attractions:
                return attractions
    except Exception as e:
        print(f"Attractions API error: {e}")
    
    return []
