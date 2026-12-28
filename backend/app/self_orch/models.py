"""Self-orchestration run, task, artifact, and request models."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

from app.projects.models import ReadinessResult, new_id, utcnow

TaskStatus = Literal[
    "blocked",
    "ready",
    "waiting_for_result",
    "failed_validation",
    "rate_limited",
    "paused",
    "completed",
]

RunStatus = Literal["blocked", "running", "paused", "completed"]
HandoffMode = Literal["manual", "assisted", "automatic"]
OutputKind = Literal["research", "markdown", "code", "review"]
Capability = Literal["research", "writing", "coding", "critique"]


class WorkerInfo(BaseModel):
    id: str
    name: str
    url: str
    capabilities: list[Capability]
    live: bool = True
    notes: str = ""


class ValidationReport(BaseModel):
    passed: bool = False
    score_pct: int = 0
    issues: list[str] = Field(default_factory=list)
    checks: dict[str, bool] = Field(default_factory=dict)


class SelfOrchTask(BaseModel):
    id: str
    key: str
    title: str
    goal: str
    capability: Capability
    output_kind: OutputKind
    depends_on: list[str] = Field(default_factory=list)
    acceptance: list[str] = Field(default_factory=list)
    worker_id: str
    worker_name: str
    worker_url: str
    prompt: str
    status: TaskStatus = "blocked"
    result_text: str | None = None
    validation: ValidationReport | None = None
    attempt: int = 1
    pause_reason: str | None = None


class SelfOrchArtifact(BaseModel):
    id: str
    task_id: str
    filename: str
    content: str
    created_at: str


class SelfOrchRun(BaseModel):
    id: str
    project_id: str
    status: RunStatus = "running"
    force: bool = False
    planner: str = "deterministic"
    spec_markdown: str = ""
    tasks: list[SelfOrchTask] = Field(default_factory=list)
    artifacts: list[SelfOrchArtifact] = Field(default_factory=list)
    blocked: bool = False
    block_reasons: list[str] = Field(default_factory=list)
    readiness: ReadinessResult | None = None
    created_at: str = ""
    updated_at: str = ""

    def task_map(self) -> dict[str, SelfOrchTask]:
        return {t.id: t for t in self.tasks}

    def touch(self) -> None:
        self.updated_at = utcnow().isoformat()


class StartSelfOrchRequest(BaseModel):
    force: bool = False
    restart: bool = False


class SubmitResultRequest(BaseModel):
    content: str = Field(min_length=1, max_length=200_000)


class RerouteRequest(BaseModel):
    worker_id: str | None = Field(default=None, max_length=40)


def new_run_id() -> str:
    return new_id("sor_")


def new_task_id() -> str:
    return new_id("sot_")


def new_artifact_id() -> str:
    return new_id("soa_")


def run_public_dict(run: SelfOrchRun) -> dict[str, Any]:
    return run.model_dump(mode="json")
