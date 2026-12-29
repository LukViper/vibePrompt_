"""Import external AI chats, rename projects, and delete projects."""

from __future__ import annotations

from app.compilation.readiness import assess_readiness
from app.projects.import_chat import extract_import, parse_turns

LABELED_CHAT = """
# WinLog

You said:
Help IR analysts investigate Windows Event Logs.

ChatGPT said:
Objective: Help IR analysts investigate Windows Event Logs
Problem statement: Raw EVTX is hard to query during investigations
Target users:
- IR analysts
Success criteria:
- Load EVTX and filter by Event ID
Functional requirements:
- Ingest Windows EVTX files
Non-functional requirements:
- Runs on a single laptop
In scope:
- EVTX ingest
- Normalized query UI
Out of scope:
- Real-time detection engine
Tech stack:
- Python
- FastAPI
- SQLite
Architecture: Batch ingest → normalize → SQLite → query UI
Data model: events(id, event_id, timestamp, payload)
Constraints:
- Solo developer, 4-week MVP
Decisions:
- Use case: Investigation assistance
- Backend: Python + FastAPI
Rejected approaches:
- Elasticsearch because Infra complexity
Testing: pytest for parsers
"""


def test_parse_chatgpt_turns():
    turns = parse_turns(LABELED_CHAT)
    user_turns = [turn for turn in turns if turn.role == "user"]
    assert user_turns
    assert any("IR analysts" in turn.content for turn in user_turns)
    assert any(turn.role == "assistant" for turn in turns)


def test_extract_labeled_chat_fills_project_fields():
    extraction = extract_import(LABELED_CHAT, source="chatgpt")
    assert extraction.name == "WinLog"
    assert extraction.patch.objective
    assert extraction.patch.intended_users == ["IR analysts"]
    assert extraction.patch.tech_stack
    assert "architecture_notes" in extraction.extracted_fields
    assert extraction.patch.add_functional_requirements


def test_import_rename_delete_and_self_orch_ready(client):
    imported = client.post(
        "/api/projects/import",
        json={"transcript": LABELED_CHAT, "source": "chatgpt"},
    )
    assert imported.status_code == 200, imported.text
    body = imported.json()
    project = body["project"]
    pid = project["id"]
    assert project["name"] == "WinLog"
    assert project["objective"]
    assert project["intended_users"] == ["IR analysts"]
    assert any("Imported from chatgpt" in m["content"] for m in project["messages"])
    readiness = assess_readiness(
        __import__("app.projects.models", fromlist=["ProjectState"]).ProjectState.model_validate(project)
    )
    assert body["readiness"]["implementation_ready"] is True
    assert readiness.implementation_ready is True

    renamed = client.patch(f"/api/projects/{pid}", json={"name": "WinLog IR"})
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["name"] == "WinLog IR"

    listed = client.get("/api/projects")
    assert any(item["id"] == pid and item["name"] == "WinLog IR" for item in listed.json())

    started = client.post(f"/api/projects/{pid}/self-orchestration", json={})
    assert started.status_code == 200, started.text
    assert started.json()["blocked"] is False
    assert started.json()["tasks"]

    deleted = client.delete(f"/api/projects/{pid}")
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] is True
    missing = client.get(f"/api/projects/{pid}")
    assert missing.status_code == 404
    listed_after = client.get("/api/projects")
    assert all(item["id"] != pid for item in listed_after.json())


def test_import_unlabeled_chat_still_creates_project(client):
    imported = client.post(
        "/api/projects/import",
        json={
            "name": "Scratch idea",
            "source": "claude",
            "transcript": "User:\nBuild a tiny notes app for my desk.\n\nClaude:\nStart with local storage and a search box.",
        },
    )
    assert imported.status_code == 200, imported.text
    project = imported.json()["project"]
    assert project["name"] == "Scratch idea"
    assert "notes app" in (project["objective"] or "")
    assert imported.json()["readiness"]["implementation_ready"] is False


def test_import_json_messages(client):
    imported = client.post(
        "/api/projects/import",
        json={
            "source": "other",
            "transcript": """
            {"title": "Desk Notes", "messages": [
              {"role": "user", "content": "Objective: Capture desk notes quickly"},
              {"role": "assistant", "content": "Target users:\\n- Solo makers\\nTech stack:\\n- SQLite"}
            ]}
            """,
        },
    )
    assert imported.status_code == 200, imported.text
    project = imported.json()["project"]
    assert project["name"] == "Desk Notes"
    assert project["objective"]
