"""Slow down password guessing: too many failed sign-ins from one address (or
for one email) within a window → 429 until the window passes.

In memory, per process — enough for a single-instance personal app.
"""

import time
from collections import defaultdict, deque

from app.core.config import settings

WINDOW_SECONDS = 15 * 60

_failures: dict[str, deque[float]] = defaultdict(deque)


def _recent(key: str, now: float) -> deque[float]:
    q = _failures[key]
    while q and now - q[0] > WINDOW_SECONDS:
        q.popleft()
    return q


def retry_after(keys: list[str]) -> int:
    """Seconds until another attempt is allowed (0 = allowed now)."""
    now = time.monotonic()
    wait = 0.0
    for key in keys:
        q = _recent(key, now)
        if len(q) >= settings.login_max_failures:
            wait = max(wait, WINDOW_SECONDS - (now - q[0]))
    return int(wait) + 1 if wait else 0


def record_failure(keys: list[str]) -> None:
    now = time.monotonic()
    for key in keys:
        _recent(key, now).append(now)


def clear(keys: list[str]) -> None:
    for key in keys:
        _failures.pop(key, None)


def reset() -> None:
    """Forget everything (tests)."""
    _failures.clear()
