"""Deterministic output validation for worker results."""

from __future__ import annotations

import re

from app.self_orch.artifacts import extract_code_files, fences_are_closed
from app.self_orch.models import SelfOrchTask, ValidationReport

_CODE_FENCE = re.compile(r"```")
_FILE_HINT = re.compile(r"\b[\w./-]+\.(py|ts|tsx|js|jsx|html|css|md|json|sql)\b", re.I)
_BULLET = re.compile(r"^\s*([-*]|\d+\.)\s+\S+", re.M)


def validate_task_output(task: SelfOrchTask, content: str) -> ValidationReport:
    text = (content or "").strip()
    issues: list[str] = []
    checks: dict[str, bool] = {}

    def ok(name: str, condition: bool, issue: str) -> None:
        checks[name] = condition
        if not condition:
            issues.append(issue)

    ok("non_empty", len(text) >= 80, "Output is too short to be a usable deliverable.")
    ok(
        "not_prompt_echo",
        "VibePrompt Self-Orchestration task" not in text,
        "Output looks like the prompt was pasted back instead of a result.",
    )

    words = len(text.split())
    if task.output_kind == "research":
        ok(
            "research_structure",
            bool(_BULLET.search(text)) or words >= 80,
            "Research output needs bullets or a substantial evidence summary.",
        )
        ok(
            "research_unknowns",
            bool(re.search(r"\b(unknown|risk|gap|assum)", text, re.I)),
            "Research output should mention unknowns, risks, gaps, or assumptions.",
        )
    elif task.output_kind == "code":
        extracted = extract_code_files(text)
        ok(
            "code_fence_or_file",
            bool(_CODE_FENCE.search(text) or _FILE_HINT.search(text)),
            "Code output must include fenced code or file paths.",
        )
        ok("code_length", words >= 40, "Code output is too short to implement the task.")
        ok(
            "closed_fences",
            fences_are_closed(text),
            "Code output is truncated: a fenced file was not closed.",
        )
        ok(
            "extractable_files",
            bool(extracted),
            "Code output must include complete files with paths so they can be packaged.",
        )
    elif task.output_kind == "review":
        ok(
            "review_checklist",
            bool(re.search(r"\b(gap|checklist|remain|assemble|next)\b", text, re.I)),
            "Review output should include gaps, a checklist, or next assembly steps.",
        )
    else:
        ok("markdown_length", words >= 40, "Markdown output is too short.")
        ok(
            "markdown_structure",
            bool(_BULLET.search(text) or re.search(r"^#+\s+\S+", text, re.M)),
            "Markdown output should use headings or lists.",
        )

    for item in task.acceptance:
        token = next((w for w in re.findall(r"[A-Za-z]{5,}", item.lower()) if w not in {"lists", "calls", "names"}), "")
        if token:
            checks[f"mentions_{token}"] = token in text.lower() or words >= 60

    passed_checks = sum(1 for v in checks.values() if v)
    total = max(len(checks), 1)
    score = int(round(100 * passed_checks / total))
    return ValidationReport(
        passed=not issues,
        score_pct=score if not issues else min(score, 70),
        issues=issues,
        checks=checks,
    )
