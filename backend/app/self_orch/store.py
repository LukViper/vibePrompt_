"""Persistence for Self-Orchestration runs, tasks, and artifacts."""

from __future__ import annotations

import json
from threading import Lock
from typing import Protocol

from app.persistence.db import DatabaseBackend, connect
from app.persistence.repository import InMemoryProjectRepository, SQLiteProjectRepository
from app.persistence.schema import apply_schema
from app.self_orch.models import SelfOrchArtifact, SelfOrchRun, SelfOrchTask

_MEMORY_STORES: dict[int, "MemorySelfOrchStore"] = {}
_MEMORY_LOCK = Lock()


class SelfOrchStore(Protocol):
    def get_active(self, project_id: str) -> SelfOrchRun | None: ...

    def save(self, run: SelfOrchRun) -> SelfOrchRun: ...


def _split_run(run: SelfOrchRun) -> tuple[dict, list[SelfOrchTask], list[SelfOrchArtifact]]:
    payload = run.model_dump(mode="json")
    tasks = [SelfOrchTask.model_validate(t) for t in payload.pop("tasks", [])]
    artifacts = [SelfOrchArtifact.model_validate(a) for a in payload.pop("artifacts", [])]
    return payload, tasks, artifacts


def _join_run(meta: dict, tasks: list[SelfOrchTask], artifacts: list[SelfOrchArtifact]) -> SelfOrchRun:
    data = dict(meta)
    data["tasks"] = [t.model_dump(mode="json") for t in tasks]
    data["artifacts"] = [a.model_dump(mode="json") for a in artifacts]
    return SelfOrchRun.model_validate(data)


class MemorySelfOrchStore:
    def __init__(self) -> None:
        self._runs: dict[str, SelfOrchRun] = {}
        self._lock = Lock()

    def get_active(self, project_id: str) -> SelfOrchRun | None:
        with self._lock:
            matches = [r for r in self._runs.values() if r.project_id == project_id]
            if not matches:
                return None
            matches.sort(key=lambda r: r.updated_at or r.created_at, reverse=True)
            return matches[0].model_copy(deep=True)

    def save(self, run: SelfOrchRun) -> SelfOrchRun:
        with self._lock:
            run.touch()
            self._runs[run.id] = run.model_copy(deep=True)
            return run.model_copy(deep=True)


class SqlSelfOrchStore:
    def __init__(self, backend: DatabaseBackend, target: str) -> None:
        self.backend = backend
        self.target = target
        self._lock = Lock()
        self._init_db()

    def _connect(self):
        return connect(self.backend, self.target)

    def _init_db(self) -> None:
        with self._lock, self._connect() as conn:
            apply_schema(conn)

    def get_active(self, project_id: str) -> SelfOrchRun | None:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                """
                SELECT id, data FROM self_orch_runs
                WHERE project_id = ?
                ORDER BY updated_at DESC
                LIMIT 1
                """,
                (project_id,),
            ).fetchone()
            if row is None:
                return None
            run_id = row["id"] if isinstance(row, dict) or hasattr(row, "keys") else row[0]
            data = row["data"] if isinstance(row, dict) or hasattr(row, "keys") else row[1]
            meta = json.loads(data)
            task_rows = conn.execute(
                "SELECT data FROM self_orch_tasks WHERE run_id = ? ORDER BY created_at",
                (run_id,),
            ).fetchall()
            art_rows = conn.execute(
                "SELECT data FROM self_orch_artifacts WHERE run_id = ? ORDER BY created_at",
                (run_id,),
            ).fetchall()
            tasks = [
                SelfOrchTask.model_validate(
                    json.loads(r["data"] if isinstance(r, dict) or hasattr(r, "keys") else r[0])
                )
                for r in task_rows
            ]
            artifacts = [
                SelfOrchArtifact.model_validate(
                    json.loads(r["data"] if isinstance(r, dict) or hasattr(r, "keys") else r[0])
                )
                for r in art_rows
            ]
            return _join_run(meta, tasks, artifacts)

    def save(self, run: SelfOrchRun) -> SelfOrchRun:
        run.touch()
        meta, tasks, artifacts = _split_run(run)
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO self_orch_runs (id, project_id, status, data, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    status = excluded.status,
                    data = excluded.data,
                    updated_at = excluded.updated_at
                """,
                (
                    run.id,
                    run.project_id,
                    run.status,
                    json.dumps(meta),
                    run.created_at,
                    run.updated_at,
                ),
            )
            conn.execute("DELETE FROM self_orch_tasks WHERE run_id = ?", (run.id,))
            conn.execute("DELETE FROM self_orch_artifacts WHERE run_id = ?", (run.id,))
            for task in tasks:
                conn.execute(
                    """
                    INSERT INTO self_orch_tasks
                    (id, run_id, project_id, status, worker_id, data, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        task.id,
                        run.id,
                        run.project_id,
                        task.status,
                        task.worker_id,
                        task.model_dump_json(),
                        run.created_at,
                        run.updated_at,
                    ),
                )
            for artifact in artifacts:
                conn.execute(
                    """
                    INSERT INTO self_orch_artifacts
                    (id, run_id, task_id, project_id, filename, content, data, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        artifact.id,
                        run.id,
                        artifact.task_id,
                        run.project_id,
                        artifact.filename,
                        artifact.content,
                        artifact.model_dump_json(),
                        artifact.created_at,
                    ),
                )
            conn.commit()
        return run.model_copy(deep=True)


def store_for_repository(repo: object) -> SelfOrchStore:
    if isinstance(repo, SQLiteProjectRepository):
        return SqlSelfOrchStore(repo.backend, repo.target)
    if isinstance(repo, InMemoryProjectRepository):
        key = id(repo)
        with _MEMORY_LOCK:
            store = _MEMORY_STORES.get(key)
            if store is None:
                store = MemorySelfOrchStore()
                _MEMORY_STORES[key] = store
            return store
    # Fallback for unexpected test doubles.
    key = id(repo)
    with _MEMORY_LOCK:
        store = _MEMORY_STORES.get(key)
        if store is None:
            store = MemorySelfOrchStore()
            _MEMORY_STORES[key] = store
        return store
