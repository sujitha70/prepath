"""In-process counters for the admin diagnostics view (reset on restart)."""
import threading
from collections import defaultdict, deque

_lock = threading.Lock()
_calls = defaultdict(int)
_latencies = defaultdict(lambda: deque(maxlen=200))


def record(engine: str, ms: float) -> None:
    with _lock:
        _calls[engine] += 1
        _latencies[engine].append(ms)


def summary() -> dict:
    with _lock:
        out = {}
        for engine, count in _calls.items():
            values = sorted(_latencies[engine])
            p95 = values[max(0, int(len(values) * 0.95) - 1)] if values else 0
            out[engine] = {
                "calls": count,
                "p95_ms": round(p95, 1),
                "avg_ms": round(sum(values) / len(values), 1) if values else 0,
            }
        return out
