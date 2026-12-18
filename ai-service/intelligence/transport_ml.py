import pickle
from pathlib import Path

import numpy as np

MODEL_PATH = Path(__file__).resolve().parent.parent / "models" / "transport_model.pkl"
TRANSPORT_LABELS = {
    0: "Cab",
    1: "Bus",
    2: "Train",
    3: "Flight",
}
LABEL_TO_CODE = {v: k for k, v in TRANSPORT_LABELS.items()}

_CACHED_MODEL = None


def build_transport_features(distance, budget, travelers, days, travel_type="city"):
    """Build numeric feature vector shared by model training and inference."""
    dist = max(0.0, float(distance or 0.0))
    total_budget = max(1.0, float(budget or 1.0))
    num_travelers = max(1, int(travelers or 1))
    num_days = max(1, int(days or 1))
    budget_per_person = total_budget / num_travelers
    is_international = 1.0 if str(travel_type or "city").strip().lower() == "international" else 0.0
    return np.array(
        [[dist, total_budget, float(num_travelers), float(num_days), budget_per_person, is_international]],
        dtype=float,
    )


def heuristic_transport(distance, budget, travelers, days, travel_type="city"):
    """Time- and budget-aware transport rule used for synthetic training and fallback."""
    dist = max(0.0, float(distance or 0.0))
    total_budget = max(1.0, float(budget or 1.0))
    num_travelers = max(1, int(travelers or 1))
    num_days = max(1, int(days or 1))
    budget_per_person = total_budget / num_travelers
    is_international = str(travel_type or "city").strip().lower() == "international"

    if is_international or dist > 1600:
        return "Flight"

    if dist < 60:
        return "Cab"

    if dist < 350:
        if dist < 180 and num_days <= 2 and budget_per_person >= 4000:
            return "Cab"
        if dist >= 180 and budget_per_person >= 2000:
            return "Train"
        return "Bus"

    if (num_days <= 2 and dist >= 500 and budget_per_person >= 8500) or (
        num_days <= 4 and dist >= 900 and budget_per_person >= 10000
    ):
        return "Flight"

    if budget_per_person < 2500 and dist < 700:
        return "Bus"

    return "Train"


def _load_model():
    global _CACHED_MODEL
    if _CACHED_MODEL is not None:
        return _CACHED_MODEL
    with open(MODEL_PATH, "rb") as model_file:
        loaded = pickle.load(model_file)
    _CACHED_MODEL = loaded["model"] if isinstance(loaded, dict) and "model" in loaded else loaded
    return _CACHED_MODEL


def predict_transport(distance, budget, travelers, days, travel_type="city"):
    """Predict best transport mode using the trained ML model with heuristic fallback."""
    dist = max(0.0, float(distance or 0.0))
    if str(travel_type or "city").strip().lower() == "international" or dist > 1600:
        return "Flight"

    try:
        model = _load_model()
        features = build_transport_features(distance, budget, travelers, days, travel_type)
        prediction = int(model.predict(features)[0])
        return TRANSPORT_LABELS.get(prediction, "Flight")
    except Exception:
        return heuristic_transport(distance, budget, travelers, days, travel_type)
