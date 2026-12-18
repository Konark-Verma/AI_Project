import requests

WMO_WEATHER_CODES = {
    0: "Clear sky",
    1: "Mainly clear",
    2: "Partly cloudy",
    3: "Overcast",
    45: "Foggy",
    48: "Rime fog",
    51: "Light drizzle",
    53: "Moderate drizzle",
    55: "Dense drizzle",
    61: "Light rain",
    63: "Moderate rain",
    65: "Heavy rain",
    71: "Light snow",
    73: "Moderate snow",
    75: "Heavy snow",
    80: "Rain showers",
    81: "Moderate showers",
    82: "Heavy showers",
    95: "Thunderstorm",
    96: "Thunderstorm with hail",
    99: "Severe thunderstorm",
}


_LOCATION_CACHE = {}


def get_location_info(city):
    """Get coordinates and ISO country code for a city using Nominatim (cached)."""
    key = str(city or "").strip().lower()
    if key and key in _LOCATION_CACHE:
        return _LOCATION_CACHE[key]

    try:
        from geopy.geocoders import Nominatim

        geo = Nominatim(user_agent="ai_travel_planner")
        location = geo.geocode(city, timeout=10, addressdetails=True)
        if location:
            country_code = None
            raw = getattr(location, "raw", None)
            if isinstance(raw, dict):
                addr = raw.get("address")
                if isinstance(addr, dict) and addr.get("country_code"):
                    country_code = str(addr["country_code"]).strip().lower()
            info = {
                "coords": (location.latitude, location.longitude),
                "country_code": country_code,
            }
            if key:
                _LOCATION_CACHE[key] = info
            return info
    except Exception as e:
        print(f"Geocoding error: {e}")

    return {"coords": (20.5937, 78.9629), "country_code": None}


def get_coordinates(city):
    """Get coordinates for a city using Nominatim (OpenStreetMap API)"""
    return get_location_info(city)["coords"]


def build_packing_tips(
    temp_c=None,
    weather_code=None,
    rain_prob=None,
    days=3,
    travel_type="city",
):
    """Generate concise condition-aware packing suggestions."""
    tips = []
    if temp_c is not None:
        if temp_c >= 29:
            tips.append("Breathable cotton clothing, sunglasses, and SPF sunscreen")
            tips.append("Refillable water bottle for daytime sightseeing")
        elif temp_c >= 18:
            tips.append("Light breathable layers plus a light evening overshirt")
            tips.append("Comfortable walking shoes for city exploration")
        elif temp_c >= 10:
            tips.append("Medium jacket or sweater for cooler mornings and evenings")
            tips.append("Closed walking shoes and layered tops")
        else:
            tips.append("Warm insulated jacket, thermal innerwear, and gloves")
            tips.append("Woolen socks and cold-weather footwear")
    else:
        tips.append("Layered clothing suited for changing daytime temperatures")

    is_rainy = (
        (weather_code is not None and int(weather_code) >= 51)
        or (rain_prob is not None and float(rain_prob) >= 35)
    )
    if is_rainy:
        tips.append("Compact travel umbrella or waterproof rain shell")

    if int(days or 1) >= 4:
        tips.append("Power bank, universal charger, and small daypack")
    if travel_type == "international":
        tips.append("Passport folder, plug adapter, and offline copies of bookings")

    return tips[:4]


def get_weather(city, coords=None, days=3, travel_type="city"):
    """Fetch live weather data from Open-Meteo API (free, no key required) plus packing tips."""
    try:
        lat_lon = coords if (coords and len(coords) >= 2) else get_coordinates(city)
        url = "https://api.open-meteo.com/v1/forecast"
        params = {
            "latitude": lat_lon[0],
            "longitude": lat_lon[1],
            "current": "temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code",
            "daily": "temperature_2m_max,temperature_2m_min,precipitation_probability_max",
            "forecast_days": 2,
            "timezone": "auto",
        }
        response = requests.get(url, params=params, timeout=6)
        if response.status_code == 200:
            data = response.json()
            current = data.get("current", {})
            daily = data.get("daily", {})

            temp_val = current.get("temperature_2m")
            feels_val = current.get("apparent_temperature")
            humidity_val = current.get("relative_humidity_2m")
            wind_val = current.get("wind_speed_10m")
            code_val = current.get("weather_code")

            max_temps = daily.get("temperature_2m_max") or []
            min_temps = daily.get("temperature_2m_min") or []
            rain_probs = daily.get("precipitation_probability_max") or []

            high_low = (
                f"{round(min_temps[0])}°C – {round(max_temps[0])}°C"
                if max_temps and min_temps and max_temps[0] is not None and min_temps[0] is not None
                else None
            )
            rain_prob = rain_probs[0] if rain_probs else None
            condition = WMO_WEATHER_CODES.get(
                int(code_val) if code_val is not None else -1,
                "Clear to partly cloudy",
            )

            return {
                "city": city,
                "temperature": f"{temp_val}°C" if temp_val is not None else "N/A",
                "feels_like": f"{feels_val}°C" if feels_val is not None else None,
                "weather": condition,
                "humidity": f"{humidity_val}%" if humidity_val is not None else "N/A",
                "wind": f"{wind_val} km/h" if wind_val is not None else None,
                "high_low": high_low,
                "rain_chance": f"{int(rain_prob)}%" if rain_prob is not None else None,
                "packing_tips": build_packing_tips(
                    temp_c=temp_val,
                    weather_code=code_val,
                    rain_prob=rain_prob,
                    days=days,
                    travel_type=travel_type,
                ),
            }
    except Exception as e:
        print(f"Weather API error: {e}")

    return {
        "city": city,
        "temperature": "N/A",
        "weather": "Forecast unavailable",
        "humidity": "N/A",
        "packing_tips": build_packing_tips(days=days, travel_type=travel_type),
    }

def get_currency_rate(from_currency="USD", to_currency="INR"):
    """Get real exchange rates from Open Exchange Rates or FIXER (free tier available)"""
    try:
        # Using exchangerate-api.com (free tier, 1500 requests/month)
        url = f"https://api.exchangerate-api.com/v4/latest/{from_currency}"
        response = requests.get(url, timeout=5)
        if response.status_code == 200:
            data = response.json()
            rate = data.get("rates", {}).get(to_currency, 1)
            return rate
    except Exception as e:
        print(f"Currency API error: {e}")
    return 1.0