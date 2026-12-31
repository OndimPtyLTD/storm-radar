"""Offline rain verification. Input rows are paired, independently verified hourly events."""
import json
import sys
from statistics import mean


def verify(rows):
    events = {}
    for row in rows:
        key = (row["station"], row["lead_hours"], row["valid_hour"])
        if key in events:
            raise ValueError("Duplicate verifying hour")
        values = row["forecast_mm"]
        if not values or not all(isinstance(x, (float, int)) and 0 <= x < float("inf")
                                 for x in [row["observed_mm"], *values.values()]):
            raise ValueError("Missing or invalid rainfall")
        events[key] = {m: abs(mm - row["observed_mm"]) for m, mm in values.items()}
    if not events:
        return []
    if len({key[:2] for key in events}) != 1:
        raise ValueError("Use one station and lead time per evaluation")
    models = set.intersection(*(set(e) for e in events.values()))
    if len(models) < 2:
        raise ValueError("Need at least two common models")
    errors = {m: mean(e[m] for e in events.values()) for m in sorted(models)}
    days = {key[2][:10] for key in events}
    enough = len(events) >= 500 and len(days) >= 90
    skill = {m: 1 / (1 + err) for m, err in errors.items()}
    return [dict(model=m, hours=len(events), mae_mm=err,
                 candidate_weight=skill[m]/sum(skill.values()) if enough else None)
            for m, err in errors.items()]


if __name__ == "__main__":
    print(json.dumps(verify(json.load(sys.stdin)), indent=2))
