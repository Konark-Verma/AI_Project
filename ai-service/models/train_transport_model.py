import pickle
import random
import sys
from pathlib import Path

import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score
from sklearn.model_selection import train_test_split

AI_SERVICE_DIR = Path(__file__).resolve().parent.parent
if str(AI_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_DIR))

from intelligence.transport_ml import (  # noqa: E402
    LABEL_TO_CODE,
    MODEL_PATH,
    build_transport_features,
    heuristic_transport,
)


def train_and_save(samples: int = 6000, seed: int = 42) -> float:
    """Generate realistic multi-feature trip samples, train a RandomForestClassifier, and save it."""
    rng = random.Random(seed)
    feature_rows = []
    labels = []

    for _ in range(samples):
        travel_type = "international" if rng.random() < 0.15 else "city"
        if travel_type == "international":
            distance = rng.uniform(1200, 12000)
            budget = rng.uniform(30000, 300000)
        else:
            distance = rng.choice([
                rng.uniform(5, 65),
                rng.uniform(60, 360),
                rng.uniform(350, 1650),
                rng.uniform(1500, 3500),
            ])
            budget = rng.uniform(1500, 120000)

        travelers = rng.randint(1, 6)
        days = rng.randint(1, 14)

        features = build_transport_features(distance, budget, travelers, days, travel_type)[0]
        label_name = heuristic_transport(distance, budget, travelers, days, travel_type)
        feature_rows.append(features)
        labels.append(LABEL_TO_CODE[label_name])

    X = np.array(feature_rows, dtype=float)
    y = np.array(labels, dtype=int)

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=seed, stratify=y
    )

    model = RandomForestClassifier(
        n_estimators=120,
        max_depth=12,
        min_samples_leaf=2,
        random_state=seed,
    )
    model.fit(X_train, y_train)
    acc = accuracy_score(y_test, model.predict(X_test))

    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(MODEL_PATH, "wb") as f:
        pickle.dump(
            {
                "model": model,
                "feature_names": [
                    "distance",
                    "budget",
                    "travelers",
                    "days",
                    "budget_per_person",
                    "is_international",
                ],
                "accuracy": acc,
            },
            f,
        )

    print(f"Trained RandomForestClassifier (test accuracy={acc:.4f}) -> {MODEL_PATH}")
    return acc


if __name__ == "__main__":
    train_and_save()
