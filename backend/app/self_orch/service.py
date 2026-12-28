"""Self-orchestration application service."""

from __future__ import annotations

from fastapi import HTTPException

from app.compilation.readiness import assess_readiness
from app.compilation.spec import compile_specification
from app.projects.models import ProjectState, utcnow
from app.self_orch.artifacts import artifact_filename, build_project_zip
from app.self_orch.models import (
    RerouteRequest,
    SelfOrchArtifact,
    SelfOrchRun,
    new_artifact_id,
    new_run_id,
)
from app.self_orch.planner import deterministic_plan
from app.self_orch.prompts import build_worker_prompt
from app.self_orch.router import RoutingError, choose_worker, next_worker
from app.self_orch.scheduler import refresh_ready_set
from app.self_orch.store import SelfOrchStore
from app.self_orch.validate import validate_task_output


class SelfOrchService:
    def __init__(self, store: SelfOrchStore) -> None:
        self.store = store

    def get_run(self, project_id: str) -> SelfOrchRun:
        run = self.store.get_active(project_id)
        if run is None:
            raise HTTPException(status_code=404, detail="No self-orchestration run for this project")
        return run

    def start(self, project: ProjectState, *, force: bool = False, restart: bool = False) -> SelfOrchRun:
        readiness = assess_readiness(project)
        existing = self.store.get_active(project.id)
        if existing and not restart and existing.status != "completed":
            return existing
        if not readiness.implementation_ready and not force:
            run = SelfOrchRun(
                id=new_run_id(),
                project_id=project.id,
                status="blocked",
                force=force,
                blocked=True,
                block_reasons=list(readiness.blockers)
                or ["Readiness Gate must pass before Self-Orchestration."],
                readiness=readiness,
                created_at=utcnow().isoformat(),
                updated_at=utcnow().isoformat(),
            )
            return run

        spec = compile_specification(project)
        tasks = deterministic_plan(project)
        now = utcnow().isoformat()
        run = SelfOrchRun(
            id=new_run_id(),
            project_id=project.id,
            status="running",
            force=force,
            planner="deterministic",
            spec_markdown=spec.markdown,
            tasks=tasks,
            readiness=readiness,
            created_at=now,
            updated_at=now,
        )
        for task in run.tasks:
            worker = choose_worker(task.capability)
            task.worker_id = worker.id
            task.worker_name = worker.name
            task.worker_url = worker.url
            task.prompt = build_worker_prompt(run, task)
        refresh_ready_set(run)
        return self.store.save(run)

    def _require_run(self, project_id: str) -> SelfOrchRun:
        run = self.store.get_active(project_id)
        if run is None or run.blocked:
            raise HTTPException(status_code=404, detail="No active self-orchestration run")
        return run

    def _task(self, run: SelfOrchRun, task_id: str):
        task = run.task_map().get(task_id)
        if task is None:
            raise HTTPException(status_code=404, detail="Task not found")
        return task

    def handoff(self, project_id: str, task_id: str) -> SelfOrchRun:
        run = self._require_run(project_id)
        if run.status == "paused":
            raise HTTPException(status_code=409, detail="Run is paused")
        task = self._task(run, task_id)
        if task.status not in {"ready", "failed_validation", "rate_limited"}:
            raise HTTPException(status_code=409, detail=f"Task cannot be handed off from {task.status}")
        task.status = "waiting_for_result"
        task.pause_reason = None
        run.touch()
        return self.store.save(run)

    def submit_result(self, project_id: str, task_id: str, content: str) -> SelfOrchRun:
        run = self._require_run(project_id)
        task = self._task(run, task_id)
        if task.status not in {"ready", "waiting_for_result", "failed_validation", "rate_limited"}:
            raise HTTPException(status_code=409, detail=f"Task cannot accept a result from {task.status}")
        report = validate_task_output(task, content)
        task.result_text = content
        task.validation = report
        if not report.passed:
            task.status = "failed_validation"
            task.attempt += 1
            task.prompt = build_worker_prompt(run, task, retry_issues=report.issues)
            run.touch()
            return self.store.save(run)

        task.status = "completed"
        filename = artifact_filename(task)
        run.artifacts = [a for a in run.artifacts if a.task_id != task.id]
        run.artifacts.append(
            SelfOrchArtifact(
                id=new_artifact_id(),
                task_id=task.id,
                filename=filename,
                content=content,
                created_at=utcnow().isoformat(),
            )
        )
        refresh_ready_set(run)
        # Rebuild prompts for newly ready dependents so they include this artifact.
        for other in run.tasks:
            if other.status == "ready":
                other.prompt = build_worker_prompt(run, other)
        return self.store.save(run)

    def retry(self, project_id: str, task_id: str) -> SelfOrchRun:
        run = self._require_run(project_id)
        task = self._task(run, task_id)
        if task.status not in {"failed_validation", "rate_limited", "waiting_for_result"}:
            raise HTTPException(status_code=409, detail="Task is not retryable")
        issues = task.validation.issues if task.validation else []
        task.status = "ready"
        task.prompt = build_worker_prompt(run, task, retry_issues=issues or None)
        task.pause_reason = None
        run.touch()
        return self.store.save(run)

    def reroute(self, project_id: str, task_id: str, body: RerouteRequest | None = None) -> SelfOrchRun:
        run = self._require_run(project_id)
        task = self._task(run, task_id)
        if task.status == "completed":
            raise HTTPException(status_code=409, detail="Completed tasks cannot be rerouted")
        try:
            if body and body.worker_id:
                worker = choose_worker(task.capability, preferred=body.worker_id)
            else:
                worker = next_worker(task.capability, task.worker_id)
        except RoutingError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        task.worker_id = worker.id
        task.worker_name = worker.name
        task.worker_url = worker.url
        issues = task.validation.issues if task.validation else None
        task.prompt = build_worker_prompt(run, task, retry_issues=issues)
        if task.status in {"failed_validation", "rate_limited", "waiting_for_result", "paused"}:
            task.status = "ready"
        task.pause_reason = None
        run.touch()
        return self.store.save(run)

    def pause_task(self, project_id: str, task_id: str, reason: str | None = None) -> SelfOrchRun:
        run = self._require_run(project_id)
        task = self._task(run, task_id)
        if task.status == "completed":
            raise HTTPException(status_code=409, detail="Completed tasks cannot be paused")
        task.status = "paused"
        task.pause_reason = reason or "Paused by user"
        run.touch()
        return self.store.save(run)

    def resume_task(self, project_id: str, task_id: str) -> SelfOrchRun:
        run = self._require_run(project_id)
        task = self._task(run, task_id)
        if task.status not in {"paused", "rate_limited"}:
            raise HTTPException(status_code=409, detail="Task is not paused")
        from app.self_orch.scheduler import dependencies_met

        task.status = "ready" if dependencies_met(task, run) else "blocked"
        task.pause_reason = None
        run.touch()
        return self.store.save(run)

    def mark_rate_limited(self, project_id: str, task_id: str) -> SelfOrchRun:
        run = self._require_run(project_id)
        task = self._task(run, task_id)
        if task.status == "completed":
            raise HTTPException(status_code=409, detail="Completed tasks cannot be rate-limited")
        task.status = "rate_limited"
        task.pause_reason = (
            f"{task.worker_name} hit a rate limit. Copy the prompt, wait, or reroute to another worker."
        )
        run.touch()
        return self.store.save(run)

    def pause_run(self, project_id: str) -> SelfOrchRun:
        run = self._require_run(project_id)
        run.status = "paused"
        run.touch()
        return self.store.save(run)

    def resume_run(self, project_id: str) -> SelfOrchRun:
        run = self._require_run(project_id)
        run.status = "running"
        refresh_ready_set(run)
        return self.store.save(run)

    def export_zip(self, project: ProjectState) -> bytes:
        run = self.get_run(project.id)
        if run.blocked:
            raise HTTPException(status_code=409, detail="Run is blocked")
        return build_project_zip(run, project.name)

    def registry_payload(self) -> dict:
        from app.self_orch.registry import WORKERS

        return {"workers": [w.model_dump() for w in WORKERS]}
