"""Regenerate vectors with the independent upstream schedulers (test tooling only)."""
import json
from datetime import datetime, timedelta, timezone
from importlib.metadata import version
from math import isclose
from pathlib import Path

import fsrs_rs_python as rust
from fsrs import Card, Rating, Scheduler, State


assert version("fsrs") == "6.3.4"
assert version("fsrs-rs-python") == "0.9.3"
model = Scheduler(desired_retention=0.9, maximum_interval=36500,
                  learning_steps=(), relearning_steps=(), enable_fuzzing=False)
core = rust.FSRS(model.parameters)
epoch = datetime(2026, 1, 1, 12, 0, 0, 123456, tzinfo=timezone.utc)


def stamp(instant):
    return instant.isoformat().replace("+00:00", "Z")


def history(name, events, initial=None):
    last = epoch
    card = Card(card_id=1, due=epoch)
    memory = None
    if initial:
        memory = rust.MemoryState(*initial)
        card = Card(card_id=1, state=State.Review, stability=initial[0], difficulty=initial[1],
                    due=epoch + timedelta(days=1), last_review=epoch)
    result = {"name": name, "steps": []}
    if initial:
        result["initial"] = dict(stability=initial[0], difficulty=initial[1], lastReview=stamp(epoch))
    for gap, grade in events:
        at = last + timedelta(seconds=gap)
        rating = Rating(grade)
        r = model.get_card_retrievability(card, at)
        item = getattr(core.next_states(memory, 0.9, (at-last).days), rating.name.lower())
        card, _ = model.review_card(card, rating, at)
        # Rust and Go bound memory stability at 36,500; Python bounds only the interval.
        assert isclose(item.memory.stability, min(36500, card.stability), rel_tol=2e-5)
        assert isclose(item.memory.difficulty, card.difficulty, rel_tol=2e-5)
        result["steps"].append(dict(at=stamp(at), rating=grade, retrievability=r,
                                    stability=item.memory.stability, difficulty=item.memory.difficulty,
                                    intervalDays=(card.due-at).days, due=stamp(card.due)))
        last, memory = at, item.memory
    return result


vectors = [history("first " + rating.name, [(0, rating.value)]) for rating in Rating]
vectors.extend([
    history("review at exact due instant", [(0, 3), (2 * 86400, 3)]),
    history("early, repeated, due and overdue",
            [(0, 4), (86400, 3), (300, 1), (0, 2), (10, 3), (86399.999999, 4),
             (86400, 1), (86400, 2), (30 * 86400, 3), (90 * 86400, 4)]),
    history("ties round to even", [(0, 2)], (2.5, 5)),
    history("saturated stability and interval", [(365 * 86400, 4)], (36500, 5)),
    history("stability floor", [(0, 1)], (0.001, 10)),
])
output = {"weights": list(model.parameters), "histories": vectors}
Path(__file__).with_name("fsrs6.json").write_bytes((json.dumps(output, indent=2) + "\n").encode())
