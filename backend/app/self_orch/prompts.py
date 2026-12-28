"""Provider-specific worker prompts."""

from __future__ import annotations

from app.self_orch.models import SelfOrchRun, SelfOrchTask
from app.self_orch.registry import get_worker

_WORKER_STYLE = {
    "chatgpt": "Use clear headings and numbered steps. Prefer practical drafts over theory.",
    "claude": "Be precise, list assumptions, and flag contradictions with the spec.",
    "gemini": "Cite concrete findings. Separate facts, inferences, and unknowns.",
    "deepseek": "Return implementation-ready code with file paths and brief comments.",
}


def _artifact_block(run: SelfOrchRun, task: SelfOrchTask) -> str:
    by_id = run.task_map()
    by_key = {t.key: t for t in run.tasks}
    chunks: list[str] = []
    for dep in task.depends_on:
        dep_task = by_id.get(dep) or by_key.get(dep)
        if dep_task is None:
            continue
        artifact = next((a for a in run.artifacts if a.task_id == dep_task.id), None)
        body = (artifact.content if artifact else dep_task.result_text) or ""
        if not body.strip():
            continue
        excerpt = body.strip()
        if len(excerpt) > 6000:
            excerpt = excerpt[:6000] + "\n…[truncated]"
        chunks.append(f"### Prior artifact: {dep_task.title}\n\n{excerpt}")
    if not chunks:
        return "_No prior artifacts. This is a root task._"
    return "\n\n".join(chunks)


def build_worker_prompt(
    run: SelfOrchRun,
    task: SelfOrchTask,
    *,
    retry_issues: list[str] | None = None,
) -> str:
    worker = get_worker(task.worker_id)
    style = _WORKER_STYLE.get(task.worker_id, "Follow the spec exactly.")
    spec = run.spec_markdown.strip()
    if len(spec) > 8000:
        spec = spec[:8000] + "\n…[truncated]"
    retry = ""
    if retry_issues:
        retry = (
            "\n## Previous attempt failed validation\n\n"
            + "\n".join(f"- {issue}" for issue in retry_issues)
            + "\n\nFix those issues in this response.\n"
        )
    acceptance = "\n".join(f"- {item}" for item in task.acceptance) or "- Complete the task goal"
    return f"""# VibePrompt Self-Orchestration task

You are a worker model. VibePrompt is the orchestrator. Complete only this task.

**Worker:** {worker.name if worker else task.worker_name}
**Task:** {task.title}
**Capability:** {task.capability}
**Required output:** {task.output_kind}

## Style
{style}

## Task goal
{task.goal}

## Acceptance checks
{acceptance}

## Output format
- Start with a one-paragraph summary.
- Then provide the full deliverable.
- For code, return every file in a closed fenced block labeled with its path.
- Finish the last file. Truncated output cannot be packaged.
- Do not ask clarifying questions; state assumptions instead.
{retry}
## Prior validated artifacts
{_artifact_block(run, task)}

## Approved project specification
{spec}
"""
