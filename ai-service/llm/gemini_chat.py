import json
import os
import re

try:
    import google.generativeai as genai
except ImportError:
    genai = None

VALID_TRANSPORTS = frozenset({'Flight', 'Train', 'Bus', 'Cab'})
VALID_TRAVEL_TYPES = frozenset({'city', 'international'})


def get_gemini_api_key():
    return os.environ.get('GEMINI_API_KEY', '').strip()


MODEL_NAMES = [
    'gemini-3.5-flash-lite',
    'gemini-3.5-flash',
    'gemini-flash-latest',
    'gemini-flash-lite-latest',
]


def _get_model():
    if genai is None:
        raise RuntimeError('The google-generativeai package is not installed.')
    api_key = get_gemini_api_key()
    if not api_key:
        raise RuntimeError('GEMINI_API_KEY is not set.')
    genai.configure(api_key=api_key)
    last_err = None
    for model_name in MODEL_NAMES:
        try:
            return genai.GenerativeModel(model_name)
        except Exception as e:
            last_err = e
            continue
    raise RuntimeError(f'No compatible Gemini model found: {last_err}')


def _generate_text(prompt, generation_config=None):
    """Generate text from Gemini, falling back across active models on API errors."""
    if genai is None:
        raise RuntimeError('The google-generativeai package is not installed.')
    api_key = get_gemini_api_key()
    if not api_key:
        raise RuntimeError('GEMINI_API_KEY is not set.')
    genai.configure(api_key=api_key)

    last_err = None
    for model_name in MODEL_NAMES:
        try:
            model = genai.GenerativeModel(model_name)
            if generation_config is not None:
                response = model.generate_content(prompt, generation_config=generation_config)
            else:
                response = model.generate_content(prompt)
            return _gemini_response_text(response)
        except Exception as e:
            last_err = e
            continue
    raise RuntimeError(f'Gemini API error: {last_err}')


def _gemini_response_text(response):
    if not response:
        return ''
    try:
        t = response.text
        if t:
            return t.strip()
    except Exception:
        pass
    try:
        parts = []
        for c in getattr(response, 'candidates', []) or []:
            for p in getattr(c.content, 'parts', []) or []:
                if getattr(p, 'text', None):
                    parts.append(p.text)
        return '\n'.join(parts).strip()
    except Exception:
        return ''


def _parse_json_loose(text):
    if not text:
        return None
    text = text.strip()
    m = re.search(r'```(?:json)?\s*([\s\S]*?)```', text)
    if m:
        text = m.group(1).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return None


def extract_trip_changes_from_message(message):
    message = message.lower()
    changes = {}

    if 'flight' in message:
        changes['transport'] = 'Flight'
    elif 'train' in message:
        changes['transport'] = 'Train'
    elif 'bus' in message:
        changes['transport'] = 'Bus'
    elif 'cab' in message or 'taxi' in message:
        changes['transport'] = 'Cab'

    budget_match = re.search(r'[₹$]?\s*([0-9]{1,3}(?:[.,][0-9]{3})*(?:[.,][0-9]+)?)\s*(?:inr|rs|rupees)?', message)
    if budget_match:
        value = budget_match.group(1).replace(',', '').replace(' ', '')
        try:
            num = float(value)
            if num > 0:
                changes['budget'] = num
        except ValueError:
            pass

    days_match = re.search(r'(\d+)\s*(?:days|day)', message)
    if days_match:
        changes['days'] = int(days_match.group(1))

    travelers_match = re.search(r'(\d+)\s*(?:travelers|traveller|people|persons|guests)', message)
    if travelers_match:
        changes['travelers'] = int(travelers_match.group(1))

    if 'international' in message:
        changes['travel_type'] = 'international'
    elif 'city travel' in message or 'domestic' in message or 'local' in message:
        changes['travel_type'] = 'city'

    itinerary_verbs = ('replace', 'swap', 'change', 'make', 'add', 'focus', 'update', 'relax', 'include', 'edit', 'skip')
    if re.search(r'\bday\s*\d+\b|\bitinerary\b|\bschedule\b', message) and any(v in message for v in itinerary_verbs):
        changes['itinerary_instruction'] = message.strip()

    if any(k in message for k in ('re run', 're-run', 'rerun', 'regenerate', 'recalculate', 'replan', 'run again', 'wrong spelling', 'spelling')):
        changes['rerun'] = True

    date_match = re.search(r'\b(20\d{2}-\d{2}-\d{2})\b', message)
    if date_match:
        changes['departure_date'] = date_match.group(1)

    return changes


def build_plan_context(plan):
    if not plan:
        return ''

    parts = [
        f"Trip type: {plan.get('travel_type', 'city')}",
        f"Route: {' → '.join(plan.get('route', []))}",
        f"Transport: {plan.get('transport', 'N/A')}",
        f"Distance: {plan.get('distance', 'N/A')} km",
        f"Budget plan: {plan.get('budget_plan', 'N/A')}",
    ]

    if plan.get('itinerary'):
        parts.append('Itinerary: ' + ' | '.join(plan.get('itinerary', [])[:6]))

    if plan.get('places'):
        places = [p.get('name') if isinstance(p, dict) else str(p) for p in plan.get('places', [])]
        parts.append('Top attractions: ' + ', '.join(places[:6]))

    if plan.get('weather'):
        weather = plan.get('weather')
        if isinstance(weather, dict):
            parts.append(f"Weather: {weather.get('temperature', 'N/A')}, {weather.get('weather', 'N/A')}")
        else:
            parts.append(f"Weather: {weather}")

    return '\n'.join(parts)


def normalize_intent_payload(raw):
    """Validate and normalize intent JSON from the model."""
    if not isinstance(raw, dict):
        return {'needs_replan': False, 'changes': {}, 'explanation': ''}

    needs = bool(raw.get('needs_replan'))
    changes = raw.get('changes') or {}
    if not isinstance(changes, dict):
        changes = {}

    out = {}
    t = changes.get('transport')
    if t is not None and str(t).strip():
        cap = str(t).strip().title()
        if cap.lower() == 'cab':
            cap = 'Cab'
        if cap in VALID_TRANSPORTS:
            out['transport'] = cap

    for key, cast in (
        ('budget', float),
        ('travelers', int),
        ('days', int),
    ):
        v = changes.get(key)
        if v is None:
            continue
        try:
            if key == 'budget':
                out[key] = float(v)
            else:
                out[key] = int(v)
        except (TypeError, ValueError):
            pass

    tt = changes.get('travel_type')
    if tt is not None:
        s = str(tt).strip().lower()
        if s in VALID_TRAVEL_TYPES:
            out['travel_type'] = s

    instr = changes.get('itinerary_instruction')
    if instr is not None and str(instr).strip():
        out['itinerary_instruction'] = str(instr).strip()[:240]

    for str_key in ('source', 'destination'):
        val = changes.get(str_key)
        if val is not None and str(val).strip():
            out[str_key] = str(val).strip()[:120]

    dep_date = changes.get('departure_date')
    if dep_date is not None and re.fullmatch(r'20\d{2}-\d{2}-\d{2}', str(dep_date).strip()):
        out['departure_date'] = str(dep_date).strip()

    if changes.get('rerun'):
        out['rerun'] = True

    explanation = str(raw.get('explanation', '') or '')[:500]
    if needs and not out:
        needs = False
    return {'needs_replan': needs, 'changes': out, 'explanation': explanation}


def detect_trip_replan_intent(message, plan=None, trip_context=None):
    """
    Use Gemini to decide if the user wants to change assumptions and re-run the planner.
    Returns dict: needs_replan (bool), changes (dict), explanation (str).
    """
    plan_context = build_plan_context(plan) if plan else ''
    trip_line = ''
    if trip_context:
        trip_line = (
            f"\nCurrent trip parameters: source={trip_context.get('source')}, "
            f"destination={trip_context.get('destination')}, budget={trip_context.get('budget')}, "
            f"travelers={trip_context.get('travelers')}, days={trip_context.get('days')}, "
            f"departure_date={trip_context.get('departure_date') or 'unspecified'}, "
            f"travel_type={trip_context.get('travel_type', 'city')}."
        )

    prompt = f"""You analyze messages about an existing travel plan.
The assistant has FULL authority to modify ANY trip setting or re-run the planner whenever the user asks.
Return ONLY a JSON object (no markdown) with this exact shape:
{{
  "needs_replan": boolean,
  "changes": {{
    "source": null or corrected/new origin city string,
    "destination": null or corrected/new destination city string,
    "departure_date": null or "YYYY-MM-DD",
    "transport": null or one of "Flight","Train","Bus","Cab",
    "budget": null or number,
    "travelers": null or integer,
    "days": null or integer,
    "travel_type": null or "city" or "international",
    "itinerary_instruction": null or concise string when editing specific days/activities,
    "rerun": boolean
  }},
  "explanation": "short reason"
}}

Rules:
- Set needs_replan true whenever the user asks to change OR fix spelling of source/destination (e.g. "i wrote wrong spelling of darjrrling so re run the travel planner" -> destination: "Darjeeling", rerun: true), change departure date, switch transport, adjust budget/days/travelers/travel_type, edit/swap/replace specific day activities, or explicitly asks to re-run/replan/regenerate/refresh the plan.
- Always infer the correctly spelled real-world city name when the user reports a typo or misspelling.
- Set needs_replan false ONLY for pure greetings, thanks, or read-only factual questions that do not ask for any update or re-run.
- Extract numbers from phrases like ₹1,00,000 or 100000 INR.

Plan context:
{plan_context or '(none)'}
{trip_line}

User message: {message.strip()}
"""

    gen_config = None
    try:
        gen_config = genai.types.GenerationConfig(response_mime_type='application/json')
    except Exception:
        gen_config = None

    text = _generate_text(prompt, generation_config=gen_config)
    parsed = _parse_json_loose(text)
    if parsed is None:
        parsed = {'needs_replan': False, 'changes': {}, 'explanation': 'parse_failed'}

    intent = normalize_intent_payload(parsed)
    if not intent['needs_replan'] and not intent['changes']:
        fallback_changes = extract_trip_changes_from_message(message)
        if fallback_changes:
            intent = {
                'needs_replan': True,
                'changes': fallback_changes,
                'explanation': 'fallback_detected',
            }
    return intent


def generate_replan_reply(user_message, previous_plan, new_plan, applied_changes):
    """Short natural-language summary comparing old vs new plan after replanning."""
    prev_ctx = build_plan_context(previous_plan)
    new_ctx = build_plan_context(new_plan)
    changes_str = json.dumps(applied_changes, ensure_ascii=False)
    prompt = f"""You are a travel assistant. The trip was recalculated with new parameters.
Applied parameter changes: {changes_str}

Previous plan summary:
{prev_ctx}

New plan summary:
{new_ctx}

User asked: {user_message.strip()}

Write a concise, friendly reply (2–5 sentences) that highlights what changed, the new recommended transport if relevant, and the main budget takeaway. Do not invent numbers not present in the summaries."""

    t = _generate_text(prompt)
    return t if t else 'Here is your updated plan with the new settings.'


def revise_itinerary_with_gemini(current_itinerary, instruction, destination, days):
    """Apply a natural-language day/activity edit onto the existing day-by-day itinerary."""
    base_list = [str(item).strip() for item in (current_itinerary or []) if str(item).strip()]
    target_days = max(1, int(days or len(base_list) or 1))
    dest_name = str(destination or 'the destination').strip()

    if get_gemini_api_key() and genai is not None:
        prompt = f"""Update this {target_days}-day itinerary for {dest_name} according to the user's request.
Keep untouched days intact and only rewrite the requested day(s) or pace.

Current itinerary JSON array:
{json.dumps(base_list, ensure_ascii=False)}

User edit request: {instruction.strip()}

Return ONLY a valid JSON array of {target_days} concise strings, each starting with "Day N: ..."."""
        try:
            gen_config = None
            try:
                gen_config = genai.types.GenerationConfig(response_mime_type='application/json')
            except Exception:
                gen_config = None
            raw_text = _generate_text(prompt, generation_config=gen_config)
            parsed = _parse_json_loose(raw_text)
            if isinstance(parsed, list) and len(parsed) >= 1:
                cleaned = [str(x).strip() for x in parsed if str(x).strip()]
                if cleaned:
                    return cleaned[:target_days]
        except Exception:
            pass

    # Deterministic fallback when Gemini is unavailable
    updated = list(base_list)
    while len(updated) < target_days:
        n = len(updated) + 1
        updated.append(f'Day {n}: Explore {dest_name} local sights and markets.')

    day_match = re.search(r'\bday\s*(\d+)\b', instruction, flags=re.IGNORECASE)
    if day_match:
        day_num = int(day_match.group(1))
        if 1 <= day_num <= len(updated):
            cleaned_topic = re.sub(
                r'^(?:please\s+)?(?:replace|swap|change|update|make|edit)\s+day\s*\d+\s*(?:with|to|for|into)?\s*',
                '',
                instruction.strip(),
                flags=re.IGNORECASE,
            ).strip(' .')
            detail = cleaned_topic if cleaned_topic else instruction.strip()
            updated[day_num - 1] = f'Day {day_num}: {detail[0].upper()}{detail[1:]} in {dest_name}.' if len(detail) > 1 else f'Day {day_num}: {detail} in {dest_name}.'
            return updated

    if updated:
        updated[0] = f'{updated[0]} (Adjusted: {instruction.strip()})'
    return updated


def ask_gemini(message, plan=None, history=None):
    api_key = get_gemini_api_key()
    if not api_key:
        raise RuntimeError('GEMINI_API_KEY is not set.')
    if genai is None:
        raise RuntimeError('The google-generativeai package is not installed.')

    try:
        system_prompt = (
            'You are a helpful travel assistant. Answer the user clearly and politely. '
            'When travel plan context is available, use it to answer questions about the itinerary, budget, transport, weather, and attractions.'
        )

        plan_context = build_plan_context(plan)
        if plan_context:
            system_prompt += f'\n\nHere is the current trip plan context:\n{plan_context}'

        full_message = system_prompt + '\n\nUser: ' + message

        return _generate_text(full_message)
    except Exception as e:
        raise RuntimeError(f'Gemini API error: {str(e)}')


def generate_attractions(city, limit=20):
    """Generate both famous landmarks and rising niche places via Gemini JSON output."""
    city_name = (city or '').strip()
    if not city_name or not get_gemini_api_key() or genai is None:
        return []

    popular_target = max(8, round(limit * 0.6))
    niche_target = max(5, limit - popular_target)
    prompt = f"""List up to {limit} places to visit in {city_name}, combining:
1) About {popular_target} iconic / famous must-see landmarks ("tier": "Popular").
2) About {niche_target} lesser-known, hidden gem, or emerging niche places experiencing growing tourism — such as heritage lanes, indie art districts, botanical or birding spots, scenic viewpoints, local craft quarters, or revitalized neighborhoods ("tier": "Rising Niche").

Return ONLY a valid JSON array (no markdown or extra text), where each object has:
- "name": short official attraction name
- "description": 2 concise, informative sentences about why travelers visit and what to see
- "type": short 1-word category ("Historical", "Landmark", "Museum", "Nature", "Religious", "Beach", "Cultural", "Market", or "Arts")
- "tier": either "Popular" or "Rising Niche"
- "best_time": short phrase (e.g. "Morning (7-10 AM)", "Sunset", "Evening", "Anytime")
- "visit_duration": typical time spent (e.g. "1-2 hours", "2-3 hours")
- "entry_fee": typical ticket cost or "Free"
- "why_trending": (for "Rising Niche" places, 1 short sentence on why visitor interest is rising; omit or "" for Popular)"""

    try:
        gen_config = None
        try:
            gen_config = genai.types.GenerationConfig(response_mime_type='application/json')
        except Exception:
            gen_config = None
        raw_text = _generate_text(prompt, generation_config=gen_config)
        parsed = _parse_json_loose(raw_text)
        if not isinstance(parsed, list):
            return []

        attractions = []
        seen_names = set()
        for item in parsed[:limit]:
            if not isinstance(item, dict):
                continue
            name = str(item.get('name', '')).strip()
            description = str(item.get('description', '')).strip()
            if not name or not description or name.lower() in seen_names:
                continue
            seen_names.add(name.lower())

            place_type = str(item.get('type', 'Landmark')).strip() or 'Landmark'
            raw_tier = str(item.get('tier', 'Popular')).strip().lower()
            tier = 'Rising Niche' if any(k in raw_tier for k in ('niche', 'rising', 'hidden', 'emerging')) else 'Popular'

            entry = {
                'name': name,
                'description': description,
                'type': place_type,
                'tier': tier,
            }
            for opt_key in ('best_time', 'visit_duration', 'entry_fee', 'why_trending'):
                val = str(item.get(opt_key, '')).strip()
                if val:
                    entry[opt_key] = val
            attractions.append(entry)
        return attractions
    except Exception:
        return []
