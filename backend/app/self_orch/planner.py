"""Decompose an approved project spec into a small execution DAG."""

from __future__ import annotations

from app.compilation.spec import compile_specification
from app.projects.models import ProjectState
from app.self_orch.models import SelfOrchTask, new_task_id
from app.self_orch.scheduler import assert_acyclic


def _clip(text: str, limit: int = 280) -> str:
    value = (text or "").strip()
    if len(value) <= limit:
        return value
    return value[: limit - 1].rstrip() + "…"


def deterministic_plan(project: ProjectState) -> list[SelfOrchTask]:
    """Build a 5-task DAG from structured project state. No LLM call."""
    spec = compile_specification(project)
    objective = _clip(project.objective or project.name)
    stack = ", ".join(project.tech_stack) if project.tech_stack else "the locked stack"
    reqs = "; ".join(r.text for r in project.functional_requirements[:6]) or objective

    research = SelfOrchTask(
        id=new_task_id(),
        key="research",
        title="Collect research and constraints",
        goal=(
            f"Gather facts, comparable products, and constraints for: {objective}. "
            f"Cover requirements: {_clip(reqs, 400)}"
        ),
        capability="research",
        output_kind="research",
        depends_on=[],
        acceptance=[
            "Lists concrete sources or evidence, not vague claims",
            "Calls out unknowns and risks",
            "Maps findings back to the project objective",
        ],
        worker_id="",
        worker_name="",
        worker_url="",
        prompt="",
    )
    architecture = SelfOrchTask(
        id=new_task_id(),
        key="architecture",
        title="Draft architecture and module plan",
        goal=(
            f"Propose an implementation architecture using {stack}. "
            "Stay inside recorded scope and rejected approaches."
        ),
        capability="critique",
        output_kind="markdown",
        depends_on=["research"],
        acceptance=[
            "Names modules and data flow",
            "Respects locked tech stack",
            "Lists open decisions without inventing silent changes",
        ],
        worker_id="",
        worker_name="",
        worker_url="",
        prompt="",
    )
    implement = SelfOrchTask(
        id=new_task_id(),
        key="implement",
        title="Implement core project files",
        goal=(
            f"Produce the core implementation for {project.name} using {stack}. "
            "Return every project file in a closed markdown fence labeled with its path."
        ),
        capability="coding",
        output_kind="code",
        depends_on=["architecture"],
        acceptance=[
            "Includes file paths and code fences",
            "Implements the in-scope requirements",
            "Does not introduce rejected approaches",
        ],
        worker_id="",
        worker_name="",
        worker_url="",
        prompt="",
    )
    content = SelfOrchTask(
        id=new_task_id(),
        key="content",
        title="Write user-facing copy and usage notes",
        goal=(
            f"Write clear user-facing copy, empty states, and a short usage guide for {project.name}."
        ),
        capability="writing",
        output_kind="markdown",
        depends_on=["research"],
        acceptance=[
            "Matches intended users and success criteria",
            "Avoids unimplemented claims",
        ],
        worker_id="",
        worker_name="",
        worker_url="",
        prompt="",
    )
    assemble = SelfOrchTask(
        id=new_task_id(),
        key="assemble",
        title="Review and assemble the project package",
        goal=(
            "Review the validated artifacts, list remaining gaps, and produce an assembly "
            "README that a developer can follow to finish the project."
        ),
        capability="critique",
        output_kind="review",
        depends_on=["implement", "content"],
        acceptance=[
            "References the implementation and content artifacts",
            "Lists remaining gaps honestly",
            "Provides a concrete assembly checklist",
        ],
        worker_id="",
        worker_name="",
        worker_url="",
        prompt="",
    )
    tasks = [research, architecture, implement, content, assemble]
    # Keep spec compilation in the planner path so a missing spec fails early.
    if not spec.markdown.strip():
        raise ValueError("Compiled specification is empty")
    assert_acyclic(tasks)
    return tasks
