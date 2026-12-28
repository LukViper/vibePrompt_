"""DAG helpers for Self-Orchestration task graphs."""

from __future__ import annotations

from collections import defaultdict, deque

from app.self_orch.models import SelfOrchRun, SelfOrchTask


class DagError(ValueError):
    pass


def assert_acyclic(tasks: list[SelfOrchTask]) -> None:
    ids = {t.id for t in tasks}
    keys = {t.key: t.id for t in tasks}
    incoming: dict[str, int] = {t.id: 0 for t in tasks}
    graph: dict[str, list[str]] = defaultdict(list)

    for task in tasks:
        for dep in task.depends_on:
            dep_id = dep if dep in ids else keys.get(dep)
            if dep_id is None:
                raise DagError(f"Task {task.key} depends on unknown task {dep}")
            if dep_id == task.id:
                raise DagError(f"Task {task.key} cannot depend on itself")
            graph[dep_id].append(task.id)
            incoming[task.id] += 1

    queue = deque([tid for tid, count in incoming.items() if count == 0])
    seen = 0
    while queue:
        current = queue.popleft()
        seen += 1
        for nxt in graph[current]:
            incoming[nxt] -= 1
            if incoming[nxt] == 0:
                queue.append(nxt)
    if seen != len(tasks):
        raise DagError("Task graph contains a cycle")


def _dep_ids(task: SelfOrchTask, run: SelfOrchRun) -> list[str]:
    by_id = {t.id: t for t in run.tasks}
    by_key = {t.key: t.id for t in run.tasks}
    resolved: list[str] = []
    for dep in task.depends_on:
        if dep in by_id:
            resolved.append(dep)
        elif dep in by_key:
            resolved.append(by_key[dep])
    return resolved


def dependencies_met(task: SelfOrchTask, run: SelfOrchRun) -> bool:
    by_id = run.task_map()
    for dep_id in _dep_ids(task, run):
        dep = by_id.get(dep_id)
        if dep is None or dep.status != "completed":
            return False
    return True


def refresh_ready_set(run: SelfOrchRun) -> SelfOrchRun:
    """Mark blocked tasks ready when every dependency is completed."""
    if run.status == "paused":
        return run
    for task in run.tasks:
        if task.status in {"completed", "waiting_for_result", "paused", "rate_limited"}:
            continue
        if task.status == "failed_validation":
            continue
        if dependencies_met(task, run):
            if task.status == "blocked":
                task.status = "ready"
        else:
            if task.status == "ready":
                task.status = "blocked"
    if run.tasks and all(t.status == "completed" for t in run.tasks):
        run.status = "completed"
    elif run.status == "completed":
        run.status = "running"
    run.touch()
    return run


def ready_tasks(run: SelfOrchRun) -> list[SelfOrchTask]:
    return [t for t in run.tasks if t.status == "ready"]
