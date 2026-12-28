"""Parse an external AI chat into structured VibePrompt project state."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any

from app.grill.offline_extract import extract_explicit_tech_and_rejections
from app.projects.models import Message, ProjectState
from app.projects.state_apply import apply_state_patch
from app.providers.base import StatePatch

IMPORT_SOURCES = ("chatgpt", "claude", "gemini", "deepseek", "grok", "other")
MAX_TRANSCRIPT_CHARS = 200_000
STORED_TRANSCRIPT_CHARS = 48_000

_SPEAKER = re.compile(
    r"^(?:#{1,6}\s+|\*{1,2})?"
    r"(you said|chatgpt said|claude said|gemini said|deepseek said|grok said|"
    r"vibeprompt said|assistant said|user|assistant|human|chatgpt|claude|gemini|"
    r"deepseek|grok|vibeprompt|system)"
    r"(?:\*{1,2})?\s*:?\s*(.*)$",
    re.I,
)
_HEADING = re.compile(
    r"^(?:#{1,6}\s+|[*_]{1,2})?"
    r"(project name|name|objective|goal|problem(?: statement)?|purpose|"
    r"intended users|target users|users|audience|"
    r"success criteria|acceptance criteria|"
    r"functional requirements|requirements|features|"
    r"non[- ]functional requirements|nfrs?|"
    r"in[- ]scope|scope in|scope|"
    r"out[- ]of[- ]scope|scope out|non[- ]goals|"
    r"tech(?:nology)? stack|stack|technologies|"
    r"architecture(?: notes)?|system architecture|system design|"
    r"data model(?: notes)?|schema|"
    r"security(?: notes| requirements)?|"
    r"testing(?: notes)?|"
    r"constraints|known constraints|"
    r"decisions|"
    r"rejected approaches|rejected|"
    r"assumptions|"
    r"risks|known risks)"
    r"(?:[*_]{1,2})?\s*[:：]?\s*(.*)$",
    re.I,
)
_BULLET = re.compile(r"^\s*(?:[-*•]|\d+[.)])\s+(.*\S)\s*$")
_H1 = re.compile(r"^#\s+(.+)$")

_SECTION_FIELD = {
    "project name": "name",
    "name": "name",
    "objective": "objective",
    "goal": "objective",
    "problem": "problem_statement",
    "problem statement": "problem_statement",
    "purpose": "objective",
    "intended users": "intended_users",
    "target users": "intended_users",
    "users": "intended_users",
    "audience": "intended_users",
    "success criteria": "success_criteria",
    "acceptance criteria": "success_criteria",
    "functional requirements": "functional_requirements",
    "requirements": "functional_requirements",
    "features": "functional_requirements",
    "non-functional requirements": "non_functional_requirements",
    "non functional requirements": "non_functional_requirements",
    "nfr": "non_functional_requirements",
    "nfrs": "non_functional_requirements",
    "in-scope": "scope_in",
    "in scope": "scope_in",
    "scope in": "scope_in",
    "scope": "scope_in",
    "out-of-scope": "scope_out",
    "out of scope": "scope_out",
    "scope out": "scope_out",
    "non-goals": "scope_out",
    "non goals": "scope_out",
    "tech stack": "tech_stack",
    "technology stack": "tech_stack",
    "stack": "tech_stack",
    "technologies": "tech_stack",
    "architecture": "architecture_notes",
    "architecture notes": "architecture_notes",
    "system architecture": "architecture_notes",
    "system design": "architecture_notes",
    "data model": "data_model_notes",
    "data model notes": "data_model_notes",
    "schema": "data_model_notes",
    "security": "security_notes",
    "security notes": "security_notes",
    "security requirements": "security_notes",
    "testing": "testing_notes",
    "testing notes": "testing_notes",
    "constraints": "constraints",
    "known constraints": "constraints",
    "decisions": "decisions",
    "rejected approaches": "rejected",
    "rejected": "rejected",
    "assumptions": "assumptions",
    "risks": "risks",
    "known risks": "risks",
}

_USER_SPEAKERS = {"you said", "user", "human"}
_ASSISTANT_SPEAKERS = {
    "chatgpt said",
    "claude said",
    "gemini said",
    "deepseek said",
    "grok said",
    "assistant said",
    "vibeprompt said",
    "vibeprompt",
    "assistant",
    "chatgpt",
    "claude",
    "gemini",
    "deepseek",
    "grok",
}


@dataclass
class ChatTurn:
    role: str
    content: str


@dataclass
class ImportExtraction:
    name: str = ""
    source: str = "other"
    turns: list[ChatTurn] = field(default_factory=list)
    patch: StatePatch = field(default_factory=StatePatch)
    extracted_fields: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)


def normalize_source(source: str | None) -> str:
    value = (source or "other").strip().lower()
    return value if value in IMPORT_SOURCES else "other"


def _clip(text: str, limit: int) -> str:
    value = (text or "").strip()
    if len(value) <= limit:
        return value
    return value[: limit - 1].rstrip() + "…"


def _speaker_role(label: str) -> str | None:
    key = label.strip().lower()
    if key in _USER_SPEAKERS:
        return "user"
    if key in _ASSISTANT_SPEAKERS:
        return "assistant"
    if key == "system":
        return "system"
    return None


def _flatten_json_transcript(raw: str) -> str | None:
    text = raw.strip()
    if not text or text[0] not in "{[":
        return None
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        return None

    chunks: list[str] = []

    def add_message(role: str, content: str) -> None:
        body = (content or "").strip()
        if not body:
            return
        speaker = "User" if role == "user" else "Assistant" if role == "assistant" else role.title()
        chunks.append(f"{speaker}:\n{body}")

    def content_from(value: Any) -> str:
        if isinstance(value, str):
            return value
        if isinstance(value, list):
            parts = []
            for item in value:
                if isinstance(item, str):
                    parts.append(item)
                elif isinstance(item, dict):
                    parts.append(str(item.get("text") or item.get("content") or ""))
            return "\n".join(p for p in parts if p)
        if isinstance(value, dict):
            if "parts" in value:
                return content_from(value.get("parts"))
            return str(value.get("text") or value.get("content") or "")
        return ""

    def walk_messages(messages: Any) -> None:
        if not isinstance(messages, list):
            return
        for item in messages:
            if not isinstance(item, dict):
                continue
            role = str(
                item.get("role")
                or (item.get("author") or {}).get("role")
                or item.get("speaker")
                or "assistant"
            ).lower()
            if role in {"human", "you"}:
                role = "user"
            content = content_from(
                item.get("content")
                or item.get("text")
                or item.get("message")
                or ""
            )
            add_message("user" if role == "user" else "assistant", content)

    if isinstance(data, list):
        if data and isinstance(data[0], dict) and "mapping" in data[0]:
            for conv in data:
                if isinstance(conv, dict):
                    title = str(conv.get("title") or "").strip()
                    if title:
                        chunks.append(f"# {title}")
                    mapping = conv.get("mapping") or {}
                    if isinstance(mapping, dict):
                        nodes = []
                        for node in mapping.values():
                            if not isinstance(node, dict):
                                continue
                            message = node.get("message") or {}
                            if not isinstance(message, dict):
                                continue
                            author = message.get("author") or {}
                            role = str((author or {}).get("role") or "assistant")
                            content = content_from(message.get("content"))
                            created = message.get("create_time") or 0
                            nodes.append((created or 0, role, content))
                        for _, role, content in sorted(nodes, key=lambda item: item[0] or 0):
                            add_message("user" if role == "user" else "assistant", content)
        else:
            walk_messages(data)
    elif isinstance(data, dict):
        title = str(data.get("title") or data.get("name") or "").strip()
        if title:
            chunks.append(f"# {title}")
        walk_messages(data.get("messages") or data.get("chat") or data.get("conversation"))
        mapping = data.get("mapping")
        if isinstance(mapping, dict):
            walk_messages(
                [
                    (node or {}).get("message")
                    for node in mapping.values()
                    if isinstance(node, dict)
                ]
            )

    joined = "\n\n".join(chunks).strip()
    return joined or None


def parse_turns(transcript: str) -> list[ChatTurn]:
    lines = (transcript or "").replace("\r\n", "\n").split("\n")
    turns: list[ChatTurn] = []
    current_role = "user"
    buf: list[str] = []
    saw_speaker = False

    def flush() -> None:
        body = "\n".join(buf).strip()
        if body:
            turns.append(ChatTurn(role=current_role, content=body))
        buf.clear()

    for line in lines:
        match = _SPEAKER.match(line.strip())
        if match:
            role = _speaker_role(match.group(1))
            if role:
                saw_speaker = True
                flush()
                current_role = role
                rest = (match.group(2) or "").strip()
                if rest:
                    buf.append(rest)
                continue
        buf.append(line)
    flush()
    if not saw_speaker:
        body = (transcript or "").strip()
        return [ChatTurn(role="user", content=body)] if body else []
    return turns


def _split_items(block: str) -> list[str]:
    items: list[str] = []
    leftover: list[str] = []
    for line in (block or "").splitlines():
        match = _BULLET.match(line)
        if match:
            items.append(match.group(1).strip())
        elif line.strip():
            leftover.append(line.strip())
    if items:
        return items
    text = " ".join(leftover).strip()
    if not text:
        return []
    if "," in text and len(text) < 240:
        return [part.strip() for part in text.split(",") if part.strip()]
    return [text]


def _parse_decisions(block: str) -> list[dict[str, str]]:
    decisions: list[dict[str, str]] = []
    for item in _split_items(block):
        if ":" in item:
            title, choice = item.split(":", 1)
        elif "—" in item:
            title, choice = item.split("—", 1)
        elif " - " in item:
            title, choice = item.split(" - ", 1)
        else:
            continue
        title, choice = title.strip(), choice.strip()
        if title and choice:
            decisions.append({"title": title, "choice": choice, "rationale": "Imported from external chat"})
    return decisions


def _parse_rejected(block: str) -> list[dict[str, str]]:
    rejected: list[dict[str, str]] = []
    for item in _split_items(block):
        reason = ""
        approach = item
        if " because " in item.lower():
            idx = item.lower().index(" because ")
            approach, reason = item[:idx], item[idx + 9 :]
        elif ":" in item:
            approach, reason = item.split(":", 1)
        approach, reason = approach.strip(), reason.strip()
        if approach:
            rejected.append({"approach": approach, "reason": reason})
    return rejected


def extract_labeled_sections(text: str) -> dict[str, str]:
    sections: dict[str, list[str]] = {}
    current: str | None = None
    for raw in (text or "").replace("\r\n", "\n").split("\n"):
        line = raw.strip()
        match = _HEADING.match(line)
        if match:
            key = re.sub(r"\s+", " ", match.group(1).strip().lower())
            field = _SECTION_FIELD.get(key)
            if field:
                current = field
                sections.setdefault(current, [])
                rest = (match.group(2) or "").strip()
                if rest:
                    sections[current].append(rest)
                continue
        if current:
            sections[current].append(raw.rstrip())
    return {key: "\n".join(lines).strip() for key, lines in sections.items() if "".join(lines).strip()}


def _first_h1(text: str) -> str:
    for line in (text or "").splitlines():
        match = _H1.match(line.strip())
        if match:
            return match.group(1).strip()
    return ""


def extract_import(
    transcript: str,
    *,
    name: str | None = None,
    source: str | None = None,
    objective: str | None = None,
) -> ImportExtraction:
    raw = (transcript or "").strip()
    if len(raw) > MAX_TRANSCRIPT_CHARS:
        raw = raw[:MAX_TRANSCRIPT_CHARS]
    flattened = _flatten_json_transcript(raw)
    text = flattened or raw
    turns = parse_turns(text)
    sections = extract_labeled_sections(text)
    extraction = ImportExtraction(source=normalize_source(source), turns=turns)
    patch = StatePatch()
    extracted: list[str] = []

    def mark(field_name: str) -> None:
        if field_name not in extracted:
            extracted.append(field_name)

    provided_name = (name or "").strip()
    section_name = (sections.get("name") or "").splitlines()[0].strip() if sections.get("name") else ""
    derived_name = provided_name or section_name or _first_h1(text)
    extraction.name = _clip(derived_name, 200)

    obj = (objective or "").strip() or (sections.get("objective") or "").strip()
    problem = (sections.get("problem_statement") or "").strip()
    if not obj:
        first_user = next((turn.content for turn in turns if turn.role == "user"), "")
        obj = _clip(first_user, 2000)
        if obj:
            extraction.notes.append("Objective inferred from the first user message.")
    if obj:
        patch.objective = _clip(obj, 2000)
        mark("objective")
    if problem:
        patch.problem_statement = _clip(problem, 2000)
        mark("problem_statement")
    elif obj:
        patch.problem_statement = _clip(obj, 2000)

    list_map = {
        "intended_users": "intended_users",
        "success_criteria": "success_criteria",
        "scope_in": "add_scope_in",
        "scope_out": "add_scope_out",
        "functional_requirements": "add_functional_requirements",
        "non_functional_requirements": "add_non_functional_requirements",
        "assumptions": "add_assumptions",
        "risks": "add_known_risks",
    }
    for section_key, patch_key in list_map.items():
        items = _split_items(sections.get(section_key) or "")
        if items:
            setattr(patch, patch_key, items)
            mark(section_key)

    constraints = _split_items(sections.get("constraints") or "")
    if constraints:
        patch.add_constraints = [{"text": item, "category": "general"} for item in constraints]
        mark("constraints")

    stack_items = _split_items(sections.get("tech_stack") or "")
    if stack_items:
        patch.tech_stack = stack_items
        mark("tech_stack")

    decisions = _parse_decisions(sections.get("decisions") or "")
    if decisions:
        patch.add_decisions = decisions
        mark("decisions")

    rejected = _parse_rejected(sections.get("rejected") or "")
    if rejected:
        patch.add_rejected_approaches = rejected
        mark("rejected_approaches")

    for note_field in (
        "architecture_notes",
        "data_model_notes",
        "security_notes",
        "testing_notes",
    ):
        value = (sections.get(note_field) or "").strip()
        if value:
            setattr(patch, note_field, _clip(value, 4000))
            setattr(patch, f"{note_field}_mode", "replace")
            mark(note_field)

    offline = extract_explicit_tech_and_rejections(text)
    if offline.patch.tech_stack:
        existing = list(patch.tech_stack or [])
        for token in offline.patch.tech_stack:
            if token not in existing:
                existing.append(token)
        patch.tech_stack = existing
        mark("tech_stack")
    if offline.patch.add_rejected_approaches:
        existing_r = list(patch.add_rejected_approaches or [])
        existing_r.extend(offline.patch.add_rejected_approaches)
        patch.add_rejected_approaches = existing_r
        mark("rejected_approaches")

    if not extraction.name:
        seed = patch.objective or patch.problem_statement or "Imported chat"
        extraction.name = _clip(seed.split("\n", 1)[0], 60) or "Imported chat"

    extraction.patch = patch
    extraction.extracted_fields = extracted
    return extraction


def apply_import(project: ProjectState, extraction: ImportExtraction, transcript: str) -> ProjectState:
    project.name = extraction.name or project.name
    apply_state_patch(project, extraction.patch, allow_contradictions=True)
    stored = _clip(transcript.strip(), STORED_TRANSCRIPT_CHARS)
    source_label = extraction.source if extraction.source != "other" else "another AI chat"
    project.messages.append(
        Message(
            role="user",
            content=f"Imported from {source_label}:\n\n{stored}",
            metadata={"imported": True, "source": extraction.source},
        )
    )
    fields = ", ".join(extraction.extracted_fields) or "no labeled fields"
    note_lines = [
        f"Imported a {source_label} conversation into this project.",
        f"Extracted: {fields}.",
    ]
    if extraction.notes:
        note_lines.extend(extraction.notes)
    note_lines.append(
        "Review the inspector. Self-Orchestration unlocks when the Readiness Gate has the required project details."
    )
    project.messages.append(
        Message(
            role="assistant",
            content=" ".join(note_lines),
            metadata={"imported": True, "source": extraction.source},
        )
    )
    project.touch()
    return project


_IMPORT_EXTRACT_INSTRUCTION = """Extract a project brief from this imported AI chat.
Use only facts stated in the chat. Do not invent missing decisions.
Fill state_patch with any explicit objective, users, requirements, stack, architecture, scope, constraints, data model, and security notes.
Keep the reply short.
"""


async def enrich_import_with_provider(engine: Any, extraction: ImportExtraction, transcript: str) -> ImportExtraction:
    """Best-effort live extraction for unlabeled chats. Heuristic labels stay authoritative."""
    if engine is None or getattr(engine, "using_offline_primary", True):
        return extraction
    primary = getattr(engine, "primary", None)
    if primary is None or not getattr(primary, "is_available", lambda: False)():
        return extraction
    clipped = _clip(transcript, 12_000)
    try:
        analysis = await primary.analyze_primary(
            project_snapshot={"import_source": extraction.source, "name": extraction.name},
            user_message=f"{_IMPORT_EXTRACT_INSTRUCTION}\n\nImported chat:\n{clipped}",
            conversation_tail=[],
            behavioural_mode="plan",
        )
    except Exception:
        extraction.notes.append("Live extraction was unavailable; used labeled chat text only.")
        return extraction
    incoming = getattr(analysis, "state_patch", None)
    if incoming is None:
        return extraction
    extraction.patch = merge_missing_patch(extraction.patch, incoming)
    for field_name in (
        "objective",
        "problem_statement",
        "intended_users",
        "success_criteria",
        "tech_stack",
        "architecture_notes",
        "data_model_notes",
        "security_notes",
        "testing_notes",
    ):
        value = getattr(extraction.patch, field_name, None)
        if value and field_name not in extraction.extracted_fields:
            extraction.extracted_fields.append(field_name)
    if extraction.patch.add_functional_requirements and "functional_requirements" not in extraction.extracted_fields:
        extraction.extracted_fields.append("functional_requirements")
    if extraction.patch.add_non_functional_requirements and "non_functional_requirements" not in extraction.extracted_fields:
        extraction.extracted_fields.append("non_functional_requirements")
    if extraction.patch.add_scope_in and "scope_in" not in extraction.extracted_fields:
        extraction.extracted_fields.append("scope_in")
    if extraction.patch.add_constraints and "constraints" not in extraction.extracted_fields:
        extraction.extracted_fields.append("constraints")
    extraction.notes.append("Filled remaining gaps from the imported chat where the model found explicit facts.")
    return extraction


def merge_missing_patch(base: StatePatch, incoming: StatePatch) -> StatePatch:
    """Fill empty heuristic fields from a later extraction without overwriting labels."""
    data = base.model_dump()
    extra = incoming.model_dump()
    for key, value in extra.items():
        if value in (None, "", [], {}):
            continue
        current = data.get(key)
        if current in (None, "", [], {}):
            data[key] = value
        elif isinstance(current, list) and isinstance(value, list):
            merged = list(current)
            for item in value:
                if item not in merged:
                    merged.append(item)
            data[key] = merged
    return StatePatch.model_validate(data)
