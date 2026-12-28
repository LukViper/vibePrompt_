"""Extract worker source files and package a project ZIP."""

from __future__ import annotations

import io
import json
import re
import zipfile
from pathlib import PurePosixPath

from app.self_orch.models import SelfOrchRun, SelfOrchTask

_FENCE = re.compile(r"```([^\n`]*)\n(.*?)```", re.S)
_OPEN_FENCE = re.compile(r"```")
_PATH = re.compile(
    r"^(?:#|//|--|/\*|<!--)?\s*(?:path:\s*)?"
    r"([A-Za-z0-9_./-]+\.[A-Za-z0-9]+)"
    r"\s*(?:\*/|-->)?$"
)
_SAFE_EXT = re.compile(
    r"\.(py|ts|tsx|js|jsx|mjs|cjs|json|html|css|scss|sql|txt|toml|yml|yaml|env|ini|cfg|md)$",
    re.I,
)


def artifact_filename(task: SelfOrchTask) -> str:
    return f"{task.key}.md"


def _safe_relpath(raw: str) -> str | None:
    value = (raw or "").strip().lstrip("./")
    if not value or value.startswith("/") or "\\" in value:
        return None
    path = PurePosixPath(value)
    if path.is_absolute() or ".." in path.parts:
        return None
    if not _SAFE_EXT.search(path.name):
        return None
    return path.as_posix()


def _path_from_line(line: str) -> str | None:
    match = _PATH.match((line or "").strip())
    if not match:
        return None
    return _safe_relpath(match.group(1))


def fences_are_closed(content: str) -> bool:
    return len(_OPEN_FENCE.findall(content or "")) % 2 == 0


def extract_code_files(content: str) -> dict[str, str]:
    """Pull path-labeled fenced files out of a worker markdown deliverable."""
    text = content or ""
    files: dict[str, str] = {}
    pending_path: str | None = None
    for match in _FENCE.finditer(text):
        info = (match.group(1) or "").strip()
        body = match.group(2)
        lines = body.splitlines()
        nonempty = [line for line in lines if line.strip()]

        info_path = _safe_relpath(info) if "/" in info or _SAFE_EXT.search(info) else None
        first_path = _path_from_line(nonempty[0]) if nonempty else None
        bare_path = _safe_relpath(nonempty[0]) if len(nonempty) == 1 else None
        label_fence = info.lower() in {"", "text", "plain", "txt"}

        if label_fence and bare_path and not info_path:
            pending_path = bare_path
            continue

        path = info_path or first_path or pending_path
        pending_path = None
        if not path:
            continue

        code_lines = lines
        if first_path and (not nonempty or nonempty[0].strip() != path):
            # Drop a leading path comment so the file starts at real source.
            start = 0
            while start < len(code_lines) and not code_lines[start].strip():
                start += 1
            if start < len(code_lines) and _path_from_line(code_lines[start]):
                code_lines = code_lines[start + 1 :]
                if code_lines and not code_lines[0].strip():
                    code_lines = code_lines[1:]
        files[path] = "\n".join(code_lines).rstrip() + "\n"
    return files


def collect_project_files(run: SelfOrchRun) -> dict[str, str]:
    files: dict[str, str] = {}
    for artifact in run.artifacts:
        files.update(extract_code_files(artifact.content))
    return files


def build_project_zip(run: SelfOrchRun, project_name: str) -> bytes:
    buf = io.BytesIO()
    completed = sum(1 for t in run.tasks if t.status == "completed")
    source_files = collect_project_files(run)
    incomplete = any(not fences_are_closed(a.content) for a in run.artifacts)
    readme_lines = [
        f"# {project_name}",
        "",
        f"Run: `{run.id}`",
        f"Status: {run.status}",
        f"Completed tasks: {completed}/{len(run.tasks)}",
        "",
        "This ZIP contains the project source extracted from validated worker results.",
        "Orchestration notes live in `docs/`.",
        "",
    ]
    if source_files:
        readme_lines.append("## Source files")
        readme_lines.append("")
        for path in sorted(source_files):
            readme_lines.append(f"- `{path}`")
        readme_lines.append("")
    else:
        readme_lines.append("No source files were extracted. Re-run the implement task and paste complete file fences.")
        readme_lines.append("")
    if incomplete:
        readme_lines.append(
            "One or more worker results were truncated. Re-run the unfinished task before treating this as a complete project."
        )
        readme_lines.append("")

    plan = {
        "run_id": run.id,
        "project_id": run.project_id,
        "status": run.status,
        "planner": run.planner,
        "tasks": [
            {
                "id": t.id,
                "key": t.key,
                "title": t.title,
                "depends_on": t.depends_on,
                "worker_id": t.worker_id,
                "status": t.status,
                "capability": t.capability,
            }
            for t in run.tasks
        ],
    }
    validation_lines = ["# Validation reports", ""]
    for task in run.tasks:
        validation_lines.append(f"## {task.title} (`{task.key}`)")
        validation_lines.append(f"- Status: {task.status}")
        if task.validation:
            validation_lines.append(f"- Passed: {task.validation.passed}")
            validation_lines.append(f"- Score: {task.validation.score_pct}%")
            for issue in task.validation.issues:
                validation_lines.append(f"- Issue: {issue}")
        else:
            validation_lines.append("- No result submitted yet")
        validation_lines.append("")

    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("README.md", "\n".join(readme_lines))
        for path, body in sorted(source_files.items()):
            zf.writestr(path, body)
        zf.writestr("docs/spec.md", run.spec_markdown or "")
        zf.writestr("docs/plan.json", json.dumps(plan, indent=2))
        zf.writestr("docs/VALIDATION.md", "\n".join(validation_lines))
        for task in run.tasks:
            zf.writestr(f"docs/prompts/{task.key}.md", task.prompt or "")
        for artifact in run.artifacts:
            zf.writestr(f"docs/artifacts/{artifact.filename}", artifact.content)
    return buf.getvalue()
