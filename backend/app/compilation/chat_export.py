"""Export a project chat and structured record for cross-validation in another AI."""

from __future__ import annotations

from app.compilation.readiness import assess_readiness
from app.compilation.spec import compile_specification
from app.projects.models import FindingStatus, ProjectState

CROSS_VALIDATE_PROMPT = """You are cross-validating a VibePrompt project before implementation.

Read the structured project record and the full chat.
Challenge missing details, contradictions, unrealistic scope, and weak tech choices.
Do not invent decisions that were never made.
Call out anything that would block implementation.

Then reply with these headings only, using facts that survived your review:
Objective
Problem statement
Target users
Success criteria
Functional requirements
Non-functional requirements
In scope
Out of scope
Tech stack
Architecture
Data model
Security
Constraints
Decisions
Rejected approaches

After those headings, add:
Open issues
Questions for the owner
"""


def _bullets(items: list[str], empty: str = "_None recorded._") -> str:
    cleaned = [item.strip() for item in items if (item or "").strip()]
    if not cleaned:
        return empty
    return "\n".join(f"- {item}" for item in cleaned)


def _speaker(role: str) -> str:
    if role == "user":
        return "You said"
    if role == "assistant":
        return "VibePrompt said"
    return "System said"


def compile_chat_export(project: ProjectState) -> dict[str, str]:
    readiness = assess_readiness(project)
    spec = compile_specification(project)
    filename = f"{(project.name or 'project').replace(' ', '_')}_chat_export.md"

    lines = [
        f"# VibePrompt chat export: {project.name}",
        "",
        "Paste this whole file into ChatGPT, Claude, Gemini, or another AI to cross-validate the project.",
        "After that review, copy the labeled reply and import it back into VibePrompt.",
        "",
        "## Cross-validation prompt",
        "",
        CROSS_VALIDATE_PROMPT.strip(),
        "",
        "## Project record",
        "",
        f"**Readiness:** {readiness.status} · score {readiness.score_pct}% · "
        f"{'implementation ready' if readiness.implementation_ready else 'not implementation ready'}",
        "",
        "Objective:",
        project.objective or "_None recorded._",
        "",
        "Problem statement:",
        project.problem_statement or project.objective or "_None recorded._",
        "",
        "Target users:",
        _bullets(project.intended_users),
        "",
        "Success criteria:",
        _bullets(project.success_criteria),
        "",
        "Functional requirements:",
        _bullets([req.text for req in project.functional_requirements]),
        "",
        "Non-functional requirements:",
        _bullets([req.text for req in project.non_functional_requirements]),
        "",
        "In scope:",
        _bullets(project.scope_in),
        "",
        "Out of scope:",
        _bullets(project.scope_out),
        "",
        "Tech stack:",
        _bullets(project.tech_stack),
        "",
        "Architecture:",
        project.architecture_notes or "_None recorded._",
        "",
        "Data model:",
        project.data_model_notes or "_None recorded._",
        "",
        "Security:",
        project.security_notes or "_None recorded._",
        "",
        "Constraints:",
        _bullets([item.text for item in project.constraints]),
        "",
        "Decisions:",
    ]
    if project.decisions:
        for decision in project.decisions:
            if getattr(decision, "status", "accepted") == "superseded":
                continue
            lines.append(f"- {decision.title}: {decision.choice}")
    else:
        lines.append("_None recorded._")

    lines.extend(["", "Rejected approaches:"])
    if project.rejected_approaches:
        for item in project.rejected_approaches:
            reason = f" because {item.reason}" if item.reason else ""
            lines.append(f"- {item.approach}{reason}")
    else:
        lines.append("_None recorded._")

    open_findings = [f for f in project.findings if f.status == FindingStatus.OPEN]
    lines.extend(["", "Open findings:"])
    if open_findings:
        for finding in open_findings:
            lines.append(f"- [{finding.severity.value}] {finding.title}: {finding.challenged_claim}")
    else:
        lines.append("_None._")

    if readiness.missing_essentials:
        lines.extend(["", "Missing details:"])
        lines.extend(f"- {item}" for item in readiness.missing_essentials)

    lines.extend(["", "## Compiled specification", "", spec.markdown.strip(), "", "## Chat transcript", ""])
    if not project.messages:
        lines.append("_No messages recorded._")
    else:
        for message in project.messages:
            lines.append(f"{_speaker(message.role)}:")
            lines.append((message.content or "").strip() or "_(empty)_")
            lines.append("")

    markdown = "\n".join(lines).strip() + "\n"
    return {"markdown": markdown, "filename": filename}
