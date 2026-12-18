import requests

from llm.gemini_chat import generate_attractions
from services.location_service import get_coordinates

WIKIPEDIA_API_URL = "https://en.wikipedia.org/w/api.php"
NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search"
USER_AGENT = "ai_travel_planner/1.0"

LANDMARK_KEYWORDS = (
    "museum", "monument", "memorial", "temple", "palace", "fort", "park",
    "garden", "cathedral", "mosque", "gurdwara", "church", "tomb", "shrine",
    "gate", "observatory", "gallery", "heritage", "historic", "landmark",
    "beach", "tower", "bridge", "square", "market", "zoo", "lake",
    "waterfall", "island", "boulevard", "citadel", "basilica", "ruins",
)

EXCLUDED_KEYWORDS = (
    "attack", "parliament", "ministry", "rajya sabha", "lok sabha",
    "district", "constituency", "election", "university", "college",
    "hospital", "railway station", "metro station", "station", "métro",
    "airport", "capital city",
)


def _infer_place_type(text: str) -> str:
    lower = text.lower()
    if any(k in lower for k in ("temple", "church", "cathedral", "mosque", "gurdwara", "shrine", "basilica")):
        return "Religious"
    if any(k in lower for k in ("museum", "gallery")):
        return "Museum"
    if any(k in lower for k in ("fort", "palace", "tomb", "heritage", "historic", "ruins", "citadel")):
        return "Historical"
    if any(k in lower for k in ("beach", "island")):
        return "Beach"
    if any(k in lower for k in ("park", "garden", "lake", "waterfall", "zoo")):
        return "Nature"
    return "Landmark"


def _fetch_wikipedia_attractions(city: str, limit: int = 20) -> list[dict]:
    """Fetch real nearby landmarks from Wikipedia Geosearch around the destination coordinates."""
    try:
        lat, lon = get_coordinates(city)
        # get_coordinates returns India's center fallback (20.5937, 78.9629) when geocoding fails.
        if (round(lat, 4), round(lon, 4)) == (20.5937, 78.9629) and "nagpur" not in city.lower():
            return []

        response = requests.get(
            WIKIPEDIA_API_URL,
            params={
                "action": "query",
                "generator": "geosearch",
                "ggsradius": 10000,
                "ggscoord": f"{lat}|{lon}",
                "ggslimit": 50,
                "prop": "extracts|description|coordinates",
                "exintro": 1,
                "explaintext": 1,
                "exsentences": 2,
                "format": "json",
            },
            headers={"User-Agent": USER_AGENT},
            timeout=8,
        )
        if response.status_code != 200:
            return []

        pages = list((response.json().get("query", {}).get("pages") or {}).values())
        city_lower = city.strip().lower()
        city_variants = {city_lower, f"new {city_lower}"}

        ranked = []
        fallback_candidates = []
        for page in pages:
            title = (page.get("title") or "").strip()
            if not title or title.lower() in city_variants:
                continue

            desc = (page.get("description") or "").strip()
            extract = (page.get("extract") or "").strip()
            combined = f"{title} {desc} {extract}".lower()

            if any(bad in f"{title} {desc}".lower() for bad in EXCLUDED_KEYWORDS):
                continue

            entry = {
                "name": title,
                "description": extract or desc or f"Notable landmark in {city}.",
                "type": _infer_place_type(combined),
            }
            coords_list = page.get("coordinates") or []
            if coords_list and isinstance(coords_list, list):
                c0 = coords_list[0] or {}
                if c0.get("lat") is not None and c0.get("lon") is not None:
                    entry["lat"] = c0["lat"]
                    entry["lon"] = c0["lon"]
            if any(kw in combined for kw in LANDMARK_KEYWORDS):
                entry["tier"] = "Popular"
                ranked.append(entry)
            else:
                entry["tier"] = "Rising Niche"
                fallback_candidates.append(entry)

        results = ranked[:limit]
        if len(results) < limit:
            results.extend(fallback_candidates[: limit - len(results)])
        return results
    except Exception:
        return []


def _fetch_nominatim_attractions(city: str, limit: int = 5) -> list[dict]:
    """Secondary free fallback querying OpenStreetMap Nominatim for tourist attractions."""
    try:
        response = requests.get(
            NOMINATIM_SEARCH_URL,
            params={"q": f"tourist attractions {city}", "format": "json", "limit": limit},
            headers={"User-Agent": USER_AGENT},
            timeout=5,
        )
        if response.status_code != 200:
            return []

        attractions = []
        for item in response.json()[:limit]:
            name = (item.get("display_name") or "").split(",")[0].strip()
            if name:
                place_type = str(item.get("type") or "Landmark").replace("_", " ").title()
                attractions.append({
                    "name": name,
                    "description": f"Popular attraction in {city} ({place_type}).",
                    "type": place_type,
                })
        return attractions
    except Exception:
        return []


def _generic_destination_fallback(city: str) -> list[dict]:
    label = (city or "Destination").strip()
    return [
        {"name": f"{label} City Center", "description": f"Vibrant downtown area in {label} with local dining and culture.", "type": "Cultural"},
        {"name": f"{label} Heritage & History Walk", "description": f"Historic landmarks and architecture showcasing {label}'s past.", "type": "Historical"},
        {"name": f"{label} Local Museum", "description": f"Regional museum highlighting art, history, and artifacts of {label}.", "type": "Museum"},
        {"name": f"{label} Public Gardens", "description": f"Scenic parklands and walking trails for a relaxing afternoon in {label}.", "type": "Nature"},
        {"name": f"{label} Traditional Markets", "description": f"Bustling local markets for authentic street food and crafts in {label}.", "type": "Shopping"},
    ]


def get_places(city, secondary_city=None):
    """Dynamically fetch top tourist attractions for any destination city worldwide.

    Resolution order:
    1. Gemini LLM structured attractions (using GEMINI_API_KEY if valid)
    2. Wikipedia Geosearch + Extracts (free, no API key required)
    3. OpenStreetMap Nominatim search
    4. Destination-named generic fallback (never falls back to origin city)
    """
    city_name = (city or "").strip()
    if not city_name:
        return _generic_destination_fallback("Destination")

    gemini_places = generate_attractions(city_name, limit=20)
    if gemini_places:
        return gemini_places

    wiki_places = _fetch_wikipedia_attractions(city_name, limit=20)
    if wiki_places:
        return wiki_places

    osm_places = _fetch_nominatim_attractions(city_name, limit=18)
    if osm_places:
        return osm_places

    return _generic_destination_fallback(city_name)
