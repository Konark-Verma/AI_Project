from services.location_service import get_coordinates, get_location_info, get_weather, get_currency_rate
from planning.route_planner import calculate_distance, find_route

from intelligence.transport_ml import predict_transport
from intelligence.budget_optimizer import optimize_budget
from intelligence.feasibility import detect_international, evaluate_feasibility
from intelligence.recommendation_engine import recommend_places

from intelligence.destination_finder import get_places
from llm.itinerary_llm import generate_itinerary
from services.flight_service import get_flight_prices, get_accommodation_estimate, resolve_departure_date
from services.train_service import get_train_info


def plan_trip(source, destination, budget, travelers, days, travel_type='city', forced_transport=None, departure_date=None):
    """Generate a travel plan.

    Args:
        source (str): starting location name
        destination (str): destination name
        budget (float): budget in INR
        travelers (int): number of people
        days (int): trip duration
        travel_type (str): 'city' or 'international'
        forced_transport (str|None): if set, use this mode instead of ML prediction (e.g. 'Flight').
    """

    src_info = get_location_info(source)
    dst_info = get_location_info(destination)
    src_coords = src_info["coords"]
    dst_coords = dst_info["coords"]

    distance = calculate_distance(src_coords, dst_coords)
    is_international = detect_international(
        travel_type, distance, src_info.get("country_code"), dst_info.get("country_code")
    )
    if is_international:
        travel_type = "international"

    route = find_route(source, destination, distance)

    # Get coordinates for all waypoints in the route (including intermediate stops)
    waypoint_coords = []
    for city in route:
        if city.strip().lower() == source.strip().lower():
            waypoint_coords.append(src_coords)
        elif city.strip().lower() == destination.strip().lower():
            waypoint_coords.append(dst_coords)
        else:
            waypoint_coords.append(get_coordinates(city))

    # Predict transport mode; enforce Flight for international/cross-border routes
    if is_international:
        transport = "Flight"
    elif forced_transport:
        transport = forced_transport
    else:
        transport = predict_transport(distance, budget, travelers, days, travel_type)

    # Fetch transport availability once for the selected departure date before budget optimization
    resolved_departure_date = resolve_departure_date(departure_date, fallback_days=7)
    flights = None
    train = None
    if transport == "Flight" or travel_type == "international":
        flights = get_flight_prices(
            source,
            destination,
            days=7,
            travelers=travelers,
            departure_date=resolved_departure_date,
        )
    elif transport == "Train":
        train = get_train_info(
            source,
            destination,
            distance,
            travelers,
            departure_date=resolved_departure_date,
        )

    # Compute early feasibility check using distance, live fares, and stay estimate before expensive LLM/places calls
    accommodation = get_accommodation_estimate(destination, days)
    feasibility = evaluate_feasibility(
        distance_km=distance,
        budget=budget,
        travelers=travelers,
        days=days,
        transport=transport,
        travel_type=travel_type,
        src_country=src_info.get("country_code"),
        dst_country=dst_info.get("country_code"),
        flights=flights,
        train=train,
        accommodation=accommodation,
    )
    if forced_transport and forced_transport in feasibility.get("disabled_transports", {}):
        reason = f"{forced_transport} is not possible: {feasibility['disabled_transports'][forced_transport]}"
        if reason not in feasibility["reasons"]:
            feasibility["reasons"].append(reason)

    if feasibility["status"] == "unrealistic":
        return {
            "feasible": False,
            "error": "trip_not_possible",
            "message": "This trip plan is not possible with the current budget, duration, or route.",
            "source": source,
            "destination": destination,
            "transport": transport,
            "distance": round(distance, 2),
            "travel_type": travel_type,
            "departure_date": resolved_departure_date,
            "feasibility": feasibility,
        }

    effective_budget = budget * 0.9 if travel_type == 'international' else budget
    budget_plan = optimize_budget(
        effective_budget,
        travelers,
        days,
        source,
        destination,
        transport=transport,
        distance_km=distance,
        travel_type=travel_type,
        departure_date=resolved_departure_date,
        transport_info=flights or train,
    )

    # add flag for international fees or visa reminders
    notes = []
    if travel_type == 'international':
        notes.append('✈ This is an international trip. Consider visa requirements and processing times (typically 2-12 weeks).')
        notes.append('💱 Budget reduced by 10% to account for currency exchange fees and international transaction costs.')
        notes.append('📄 Essential documents: Valid passport (6+ months validity), travel insurance, and booking confirmations.')
        notes.append(f'🕐 Estimated flight duration for {round(distance/900)} hours approximately. Book flights in advance for better rates.')
        notes.append('🛂 Check vaccination and health requirements for your destination country.')
    else:  # city travel
        notes.append('🏙 Local travel - consider public transport for cost savings and authentic experience.')
        notes.append('🚕 Peak hours: Use carpools or public transport during rush hours for better rates.')

    places = get_places(destination, source)
    recommended_places = recommend_places(places)
    itinerary = generate_itinerary(source, destination, places, days)

    # Fetch real-time weather (reusing resolved destination coordinates)
    dest_coords = waypoint_coords[-1] if waypoint_coords else None
    weather = get_weather(destination, coords=dest_coords, days=days, travel_type=travel_type)
    currency_rate = get_currency_rate("USD", "INR") if destination.lower() in ["chennai", "delhi", "mumbai"] else 1.0

    result = {
        "feasible": True,
        "transport": transport,
        "distance": round(distance, 2),
        "route": route,
        "places": recommended_places,
        "place_details": places,
        "itinerary": itinerary,
        "budget_plan": budget_plan,
        "coords": waypoint_coords,
        "travel_type": travel_type,
        "departure_date": resolved_departure_date,
        "weather": weather,
        "flights": flights,
        "train": train,
        "accommodation": accommodation,
        "currency_rate": currency_rate,
        "feasibility": feasibility,
    }
    if notes:
        result['notes'] = notes
    return result