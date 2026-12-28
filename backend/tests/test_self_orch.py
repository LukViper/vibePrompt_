"""Self-Orchestration planner, scheduler, validation, API, and ZIP tests."""

from __future__ import annotations

import io
import zipfile

from app.compilation.readiness import assess_readiness
from app.projects.models import Constraint, Decision, ProjectState, RejectedApproach, Requirement
from app.self_orch.planner import deterministic_plan
from app.self_orch.registry import get_worker, live_workers
from app.self_orch.router import choose_worker, next_worker
from app.self_orch.scheduler import DagError, assert_acyclic, refresh_ready_set
from app.self_orch.models import SelfOrchRun, SelfOrchTask
from app.self_orch.artifacts import extract_code_files
from app.self_orch.validate import validate_task_output


def _ready_project(**kwargs) -> ProjectState:
    base = dict(
        name="WinLog",
        objective="Help IR analysts investigate Windows Event Logs",
        problem_statement="Raw EVTX is hard to query during investigations",
        intended_users=["IR analysts"],
        success_criteria=["Load EVTX and filter by Event ID"],
        scope_in=["EVTX ingest", "Normalized query UI"],
        scope_out=["Real-time detection engine"],
        tech_stack=["Python", "FastAPI", "SQLite"],
        constraints=[Constraint(text="Solo developer, 4-week MVP")],
        decisions=[
            Decision(title="Use case", choice="Investigation assistance"),
            Decision(title="Backend", choice="Python + FastAPI"),
        ],
        functional_requirements=[
            Requirement(
                text="Ingest Windows EVTX files",
                acceptance_criteria=["Sample EVTX loads without crash"],
            )
        ],
        non_functional_requirements=[
            Requirement(text="Runs on a single laptop", kind="non_functional"),
        ],
        rejected_approaches=[
            RejectedApproach(approach="Elasticsearch", reason="Infra complexity"),
        ],
        architecture_notes="Batch ingest → normalize → SQLite → query UI",
        data_model_notes="events(id, event_id, timestamp, payload)",
        testing_notes="pytest for parsers",
    )
    base.update(kwargs)
    return ProjectState(**base)


def _seed_ready(client, repo) -> str:
    created = client.post("/api/projects", json={"name": "WinLog", "objective": "Help IR"})
    assert created.status_code == 200
    pid = created.json()["id"]
    project = _ready_project()
    stored = repo.get(pid)
    assert stored is not None
    data = project.model_dump()
    data["id"] = pid
    data["messages"] = stored.messages
    repo.save(ProjectState.model_validate(data))
    return pid


RESEARCH_OK = """
Research summary for the EVTX investigation assistant.

- Source: Microsoft EVTX format notes and public parser docs.
- Risk: corrupt event records can crash a naive parser.
- Unknown: size of the sample corpus for laptop testing.
- Assumption: analysts work offline on one machine.

These findings map back to the project objective of helping IR analysts query logs.
"""

MARKDOWN_OK = """
# Architecture plan

The system uses a batch ingest path into SQLite and a small query UI.

- Ingest module reads EVTX files
- Normalize events into a local table
- Query UI filters by Event ID

Locked stack: Python, FastAPI, SQLite. No Elasticsearch.
Open decisions remain listed rather than silently changed during implementation.
"""

CODE_OK = """
Core implementation draft for the ingest path.

```python
# path: app/ingest.py
def load_evtx(path: str) -> list[dict]:
    return [{"event_id": 4624, "path": path}]
```

```python
# path: app/main.py
from fastapi import FastAPI
app = FastAPI()
```

This implements in-scope EVTX ingest with file paths and fenced code.
"""

CONTENT_OK = """
# Usage notes

Analysts open the app, load an EVTX file, and filter by Event ID.

- Empty state: ask the user to choose a log file
- Success: matching events appear in a table

Copy stays within recorded success criteria and does not claim live detection.
The usage guide names intended users and the primary success path for filtering events.
"""

REVIEW_OK = """
# Assembly review

The implementation and content artifacts cover ingest and usage notes.

Remaining gaps: add parser tests for corrupt files.

## Checklist
- Next: run pytest
- Assemble README from spec.md and artifacts
"""


def test_deterministic_plan_is_acyclic_and_has_parallel_roots():
    tasks = deterministic_plan(_ready_project())
    assert 4 <= len(tasks) <= 8
    assert_acyclic(tasks)
    keys = {t.key for t in tasks}
    assert {"research", "architecture", "implement", "content", "assemble"} <= keys
    implement = next(t for t in tasks if t.key == "implement")
    content = next(t for t in tasks if t.key == "content")
    assert implement.depends_on == ["architecture"]
    assert content.depends_on == ["research"]


def test_cycle_is_rejected():
    a = SelfOrchTask(
        id="a",
        key="a",
        title="A",
        goal="a",
        capability="research",
        output_kind="research",
        depends_on=["b"],
        worker_id="gemini",
        worker_name="Gemini",
        worker_url="https://gemini.google.com/app",
        prompt="",
    )
    b = SelfOrchTask(
        id="b",
        key="b",
        title="B",
        goal="b",
        capability="writing",
        output_kind="markdown",
        depends_on=["a"],
        worker_id="chatgpt",
        worker_name="ChatGPT",
        worker_url="https://chatgpt.com/",
        prompt="",
    )
    try:
        assert_acyclic([a, b])
        raise AssertionError("expected cycle")
    except DagError:
        pass


def test_router_prefers_capability_and_skips_unavailable():
    research = choose_worker("research")
    assert research.id == "gemini"
    coding = choose_worker("coding")
    assert coding.id == "deepseek"
    fallback = choose_worker("research", unavailable={"gemini"})
    assert fallback.id == "chatgpt"
    nxt = next_worker("coding", "deepseek")
    assert nxt.id != "deepseek"
    fallback_live = next_worker(
        "coding",
        "chatgpt",
        unavailable={"deepseek", "claude", "chatgpt"},
    )
    assert fallback_live.id == "gemini"
    assert get_worker("canva") is not None
    assert all(w.live for w in live_workers())
    assert get_worker("figma").live is False


def test_validation_rejects_short_and_accepts_structured_outputs():
    task = SelfOrchTask(
        id="t1",
        key="research",
        title="Research",
        goal="g",
        capability="research",
        output_kind="research",
        worker_id="gemini",
        worker_name="Gemini",
        worker_url="https://gemini.google.com/app",
        prompt="",
    )
    bad = validate_task_output(task, "too short")
    assert not bad.passed
    good = validate_task_output(task, RESEARCH_OK)
    assert good.passed


def test_extract_code_files_keeps_empty_modules():
    content = """
```text
backend/app/__init__.py
```

```python
# backend/app/__init__.py
```

```python
# path: backend/app/main.py
app = object()
```
"""
    files = extract_code_files(content)
    assert "backend/app/__init__.py" in files
    assert "backend/app/main.py" in files
    assert "app = object()" in files["backend/app/main.py"]


def test_code_validation_rejects_truncated_fences():
    task = SelfOrchTask(
        id="t2",
        key="implement",
        title="Implement",
        goal="g",
        capability="coding",
        output_kind="code",
        worker_id="deepseek",
        worker_name="DeepSeek",
        worker_url="https://chat.deepseek.com/",
        prompt="",
    )
    truncated = CODE_OK + "\n```python\n# path: app/broken.py\ndef unfinished(\n"
    report = validate_task_output(task, truncated)
    assert not report.passed
    assert any("truncated" in issue for issue in report.issues)
    assert validate_task_output(task, CODE_OK).passed


def test_start_blocked_until_ready(client, repo):
    created = client.post("/api/projects", json={"name": "Empty", "objective": "vague"})
    pid = created.json()["id"]
    res = client.post(f"/api/projects/{pid}/self-orchestration", json={})
    assert res.status_code == 200
    body = res.json()
    assert body["blocked"] is True
    forced = client.post(
        f"/api/projects/{pid}/self-orchestration",
        json={"force": True},
    )
    assert forced.status_code == 200
    assert forced.json()["blocked"] is False
    assert forced.json()["tasks"]


def test_sequential_unlock_validation_retry_and_zip(client, repo):
    pid = _seed_ready(client, repo)
    assert assess_readiness(repo.get(pid)).implementation_ready
    started = client.post(f"/api/projects/{pid}/self-orchestration", json={})
    assert started.status_code == 200, started.text
    run = started.json()
    assert run["blocked"] is False
    tasks = {t["key"]: t for t in run["tasks"]}
    assert tasks["research"]["status"] == "ready"
    assert tasks["architecture"]["status"] == "blocked"
    assert tasks["content"]["status"] == "blocked"

    research_id = tasks["research"]["id"]
    handoff = client.post(
        f"/api/projects/{pid}/self-orchestration/tasks/{research_id}/handoff"
    )
    assert handoff.status_code == 200
    failed = client.post(
        f"/api/projects/{pid}/self-orchestration/tasks/{research_id}/result",
        json={"content": "nope"},
    )
    assert failed.status_code == 200
    failed_task = next(t for t in failed.json()["tasks"] if t["id"] == research_id)
    assert failed_task["status"] == "failed_validation"
    retry = client.post(
        f"/api/projects/{pid}/self-orchestration/tasks/{research_id}/retry"
    )
    assert retry.status_code == 200

    ok = client.post(
        f"/api/projects/{pid}/self-orchestration/tasks/{research_id}/result",
        json={"content": RESEARCH_OK},
    )
    assert ok.status_code == 200
    after = {t["key"]: t for t in ok.json()["tasks"]}
    assert after["research"]["status"] == "completed"
    assert after["architecture"]["status"] == "ready"
    assert after["content"]["status"] == "ready"

    rate = client.post(
        f"/api/projects/{pid}/self-orchestration/tasks/{after['content']['id']}/rate-limit"
    )
    assert rate.status_code == 200
    reroute = client.post(
        f"/api/projects/{pid}/self-orchestration/tasks/{after['content']['id']}/reroute",
        json={},
    )
    assert reroute.status_code == 200
    rerouted = next(t for t in reroute.json()["tasks"] if t["key"] == "content")
    assert rerouted["status"] == "ready"
    assert rerouted["worker_id"] != after["content"]["worker_id"]

    def submit(key: str, content: str) -> dict:
        current = client.get(f"/api/projects/{pid}/self-orchestration").json()
        task = next(t for t in current["tasks"] if t["key"] == key)
        res = client.post(
            f"/api/projects/{pid}/self-orchestration/tasks/{task['id']}/result",
            json={"content": content},
        )
        assert res.status_code == 200, res.text
        done = next(t for t in res.json()["tasks"] if t["key"] == key)
        assert done["status"] == "completed", done
        return res.json()

    submit("architecture", MARKDOWN_OK)
    submit("content", CONTENT_OK)
    submit("implement", CODE_OK)
    final = submit("assemble", REVIEW_OK)
    assert final["status"] == "completed"

    zipped = client.get(f"/api/projects/{pid}/self-orchestration/export.zip")
    assert zipped.status_code == 200
    assert zipped.headers["content-type"].startswith("application/zip")
    with zipfile.ZipFile(io.BytesIO(zipped.content)) as zf:
        names = set(zf.namelist())
        assert "README.md" in names
        assert "app/ingest.py" in names
        assert "app/main.py" in names
        assert "docs/spec.md" in names
        assert "docs/plan.json" in names
        assert "docs/VALIDATION.md" in names
        assert "docs/artifacts/research.md" in names
        assert "docs/prompts/implement.md" in names
        ingest = zf.read("app/ingest.py").decode()
        assert "def load_evtx" in ingest


def test_refresh_ready_set_unlocks_dependents():
    tasks = deterministic_plan(_ready_project())
    run = SelfOrchRun(id="r1", project_id="p1", tasks=tasks)
    refresh_ready_set(run)
    research = next(t for t in run.tasks if t.key == "research")
    assert research.status == "ready"
    research.status = "completed"
    refresh_ready_set(run)
    assert next(t for t in run.tasks if t.key == "architecture").status == "ready"
    assert next(t for t in run.tasks if t.key == "content").status == "ready"
    assert next(t for t in run.tasks if t.key == "implement").status == "blocked"
