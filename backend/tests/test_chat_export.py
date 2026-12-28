"""Chat export includes a cross-validation prompt, project record, and transcript."""

from __future__ import annotations

from app.compilation.chat_export import compile_chat_export
from app.projects.import_chat import extract_import
from app.projects.models import Message, ProjectState


def test_compile_chat_export_includes_prompt_record_and_transcript():
    project = ProjectState(
        name="WinLog",
        objective="Help IR analysts investigate Windows Event Logs",
        problem_statement="Raw EVTX is hard to query",
        intended_users=["IR analysts"],
        success_criteria=["Load EVTX and filter by Event ID"],
        tech_stack=["Python", "SQLite"],
        architecture_notes="Batch ingest then query",
        messages=[
            Message(role="user", content="Help IR analysts query EVTX files."),
            Message(role="assistant", content="Lock SQLite and a local query UI."),
        ],
    )
    exported = compile_chat_export(project)
    markdown = exported["markdown"]
    assert exported["filename"] == "WinLog_chat_export.md"
    assert "cross-validating a VibePrompt project" in markdown
    assert "Objective:" in markdown
    assert "Help IR analysts investigate Windows Event Logs" in markdown
    assert "You said:" in markdown
    assert "Help IR analysts query EVTX files." in markdown
    assert "VibePrompt said:" in markdown
    assert "Lock SQLite and a local query UI." in markdown


def test_chat_export_api_round_trips_into_import(client, repo):
    created = client.post("/api/projects", json={"name": "Desk Notes", "objective": "Capture notes"})
    pid = created.json()["id"]
    project = repo.get(pid)
    assert project is not None
    project.intended_users = ["Solo makers"]
    project.tech_stack = ["React"]
    project.messages.append(Message(role="user", content="Build a tiny notes app."))
    project.messages.append(Message(role="assistant", content="Keep it local and searchable."))
    repo.save(project)

    exported = client.get(f"/api/projects/{pid}/chat-export")
    assert exported.status_code == 200, exported.text
    body = exported.json()
    assert "Chat transcript" in body["markdown"]
    assert "Build a tiny notes app." in body["markdown"]

    extracted = extract_import(body["markdown"], source="other")
    assert extracted.patch.objective
    assert "Solo makers" in (extracted.patch.intended_users or [])
