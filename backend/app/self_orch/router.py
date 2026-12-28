"""Capability-based worker routing."""

from __future__ import annotations

from app.self_orch.models import Capability, WorkerInfo
from app.self_orch.registry import get_worker, workers_for_capability


class RoutingError(ValueError):
    pass


def choose_worker(
    capability: Capability,
    *,
    unavailable: set[str] | None = None,
    preferred: str | None = None,
) -> WorkerInfo:
    blocked = unavailable or set()
    if preferred:
        worker = get_worker(preferred)
        if worker is None or not worker.live:
            raise RoutingError(f"Unknown or inactive worker: {preferred}")
        if worker.id in blocked:
            raise RoutingError(f"Worker {preferred} is marked unavailable")
        return worker

    for worker in workers_for_capability(capability):
        if worker.id not in blocked:
            return worker
    raise RoutingError(f"No live worker available for capability {capability}")


def next_worker(
    capability: Capability,
    current_id: str,
    *,
    unavailable: set[str] | None = None,
) -> WorkerInfo:
    blocked = set(unavailable or set())
    blocked.add(current_id)
    return choose_worker(capability, unavailable=blocked)
