"""HTTP routes for Self-Orchestration."""

from __future__ import annotations

from fastapi import APIRouter, Body, Depends
from fastapi.responses import Response

from app.api.deps import (
    get_repository,
    get_settings,
    get_user_store,
    require_api_secret,
    require_user_when_free_tier,
)
from app.auth.authorization import assert_can_export_spec
from app.auth.models import UserRecord
from app.config import Settings
from app.persistence.repository import ProjectRepository
from app.persistence.user_store import UserStore
from app.self_orch.models import RerouteRequest, SelfOrchRun, StartSelfOrchRequest, SubmitResultRequest
from app.self_orch.registry import WORKERS
from app.self_orch.service import SelfOrchService
from app.self_orch.store import store_for_repository

router = APIRouter(dependencies=[Depends(require_api_secret)])


def _service(repo: ProjectRepository) -> SelfOrchService:
    return SelfOrchService(store_for_repository(repo))


def _project_for_export(
    project_id: str,
    repo: ProjectRepository,
    store: UserStore,
    user: UserRecord | None,
    settings: Settings,
):
    return assert_can_export_spec(repo, store, project_id, user, settings)


@router.get("/self-orchestration/workers")
def list_workers() -> dict:
    return {"workers": [w.model_dump() for w in WORKERS]}


@router.post("/projects/{project_id}/self-orchestration", response_model=SelfOrchRun)
def start_self_orchestration(
    project_id: str,
    body: StartSelfOrchRequest | None = Body(default=None),
    repo: ProjectRepository = Depends(get_repository),
    settings: Settings = Depends(get_settings),
    user_store: UserStore = Depends(get_user_store),
    user: UserRecord | None = Depends(require_user_when_free_tier),
) -> SelfOrchRun:
    project = _project_for_export(project_id, repo, user_store, user, settings)
    req = body or StartSelfOrchRequest()
    run = _service(repo).start(project, force=req.force, restart=req.restart)
    org_id = repo.get_org_id(project_id) if hasattr(repo, "get_org_id") else None
    if org_id and not run.blocked:
        user_store.emit_audit(
            org_id=org_id,
            user_id=user.id if user else None,
            action="self_orch.start",
            target_type="project",
            target_id=project_id,
            after={"run_id": run.id, "force": req.force},
        )
    return run


@router.get("/projects/{project_id}/self-orchestration", response_model=SelfOrchRun)
def get_self_orchestration(
    project_id: str,
    repo: ProjectRepository = Depends(get_repository),
    settings: Settings = Depends(get_settings),
    user_store: UserStore = Depends(get_user_store),
    user: UserRecord | None = Depends(require_user_when_free_tier),
) -> SelfOrchRun:
    _project_for_export(project_id, repo, user_store, user, settings)
    return _service(repo).get_run(project_id)


@router.post(
    "/projects/{project_id}/self-orchestration/tasks/{task_id}/handoff",
    response_model=SelfOrchRun,
)
def handoff_task(
    project_id: str,
    task_id: str,
    repo: ProjectRepository = Depends(get_repository),
    settings: Settings = Depends(get_settings),
    user_store: UserStore = Depends(get_user_store),
    user: UserRecord | None = Depends(require_user_when_free_tier),
) -> SelfOrchRun:
    _project_for_export(project_id, repo, user_store, user, settings)
    return _service(repo).handoff(project_id, task_id)


@router.post(
    "/projects/{project_id}/self-orchestration/tasks/{task_id}/result",
    response_model=SelfOrchRun,
)
def submit_task_result(
    project_id: str,
    task_id: str,
    body: SubmitResultRequest,
    repo: ProjectRepository = Depends(get_repository),
    settings: Settings = Depends(get_settings),
    user_store: UserStore = Depends(get_user_store),
    user: UserRecord | None = Depends(require_user_when_free_tier),
) -> SelfOrchRun:
    _project_for_export(project_id, repo, user_store, user, settings)
    return _service(repo).submit_result(project_id, task_id, body.content)


@router.post(
    "/projects/{project_id}/self-orchestration/tasks/{task_id}/retry",
    response_model=SelfOrchRun,
)
def retry_task(
    project_id: str,
    task_id: str,
    repo: ProjectRepository = Depends(get_repository),
    settings: Settings = Depends(get_settings),
    user_store: UserStore = Depends(get_user_store),
    user: UserRecord | None = Depends(require_user_when_free_tier),
) -> SelfOrchRun:
    _project_for_export(project_id, repo, user_store, user, settings)
    return _service(repo).retry(project_id, task_id)


@router.post(
    "/projects/{project_id}/self-orchestration/tasks/{task_id}/reroute",
    response_model=SelfOrchRun,
)
def reroute_task(
    project_id: str,
    task_id: str,
    body: RerouteRequest | None = Body(default=None),
    repo: ProjectRepository = Depends(get_repository),
    settings: Settings = Depends(get_settings),
    user_store: UserStore = Depends(get_user_store),
    user: UserRecord | None = Depends(require_user_when_free_tier),
) -> SelfOrchRun:
    _project_for_export(project_id, repo, user_store, user, settings)
    return _service(repo).reroute(project_id, task_id, body)


@router.post(
    "/projects/{project_id}/self-orchestration/tasks/{task_id}/pause",
    response_model=SelfOrchRun,
)
def pause_task(
    project_id: str,
    task_id: str,
    repo: ProjectRepository = Depends(get_repository),
    settings: Settings = Depends(get_settings),
    user_store: UserStore = Depends(get_user_store),
    user: UserRecord | None = Depends(require_user_when_free_tier),
) -> SelfOrchRun:
    _project_for_export(project_id, repo, user_store, user, settings)
    return _service(repo).pause_task(project_id, task_id)


@router.post(
    "/projects/{project_id}/self-orchestration/tasks/{task_id}/resume",
    response_model=SelfOrchRun,
)
def resume_task(
    project_id: str,
    task_id: str,
    repo: ProjectRepository = Depends(get_repository),
    settings: Settings = Depends(get_settings),
    user_store: UserStore = Depends(get_user_store),
    user: UserRecord | None = Depends(require_user_when_free_tier),
) -> SelfOrchRun:
    _project_for_export(project_id, repo, user_store, user, settings)
    return _service(repo).resume_task(project_id, task_id)


@router.post(
    "/projects/{project_id}/self-orchestration/tasks/{task_id}/rate-limit",
    response_model=SelfOrchRun,
)
def rate_limit_task(
    project_id: str,
    task_id: str,
    repo: ProjectRepository = Depends(get_repository),
    settings: Settings = Depends(get_settings),
    user_store: UserStore = Depends(get_user_store),
    user: UserRecord | None = Depends(require_user_when_free_tier),
) -> SelfOrchRun:
    _project_for_export(project_id, repo, user_store, user, settings)
    return _service(repo).mark_rate_limited(project_id, task_id)


@router.post("/projects/{project_id}/self-orchestration/pause", response_model=SelfOrchRun)
def pause_run(
    project_id: str,
    repo: ProjectRepository = Depends(get_repository),
    settings: Settings = Depends(get_settings),
    user_store: UserStore = Depends(get_user_store),
    user: UserRecord | None = Depends(require_user_when_free_tier),
) -> SelfOrchRun:
    _project_for_export(project_id, repo, user_store, user, settings)
    return _service(repo).pause_run(project_id)


@router.post("/projects/{project_id}/self-orchestration/resume", response_model=SelfOrchRun)
def resume_run(
    project_id: str,
    repo: ProjectRepository = Depends(get_repository),
    settings: Settings = Depends(get_settings),
    user_store: UserStore = Depends(get_user_store),
    user: UserRecord | None = Depends(require_user_when_free_tier),
) -> SelfOrchRun:
    _project_for_export(project_id, repo, user_store, user, settings)
    return _service(repo).resume_run(project_id)


@router.get("/projects/{project_id}/self-orchestration/export.zip")
def export_self_orchestration_zip(
    project_id: str,
    repo: ProjectRepository = Depends(get_repository),
    settings: Settings = Depends(get_settings),
    user_store: UserStore = Depends(get_user_store),
    user: UserRecord | None = Depends(require_user_when_free_tier),
) -> Response:
    project = _project_for_export(project_id, repo, user_store, user, settings)
    payload = _service(repo).export_zip(project)
    filename = f"{project.name.replace(' ', '_') or 'project'}_self_orch.zip"
    return Response(
        content=payload,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
