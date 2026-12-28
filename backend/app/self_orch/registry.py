"""Worker registry for Self-Orchestration.

MVP live workers: ChatGPT, Claude, Gemini, DeepSeek.
Grok / Lovable / Canva / Figma are stubs for later adapters.
"""

from __future__ import annotations

from app.self_orch.models import Capability, WorkerInfo

WORKERS: tuple[WorkerInfo, ...] = (
    WorkerInfo(
        id="chatgpt",
        name="ChatGPT",
        url="https://chatgpt.com/",
        capabilities=["writing", "research", "critique"],
        notes="Free-tier web chat. Strong at drafting and synthesis.",
    ),
    WorkerInfo(
        id="claude",
        name="Claude",
        url="https://claude.ai/new",
        capabilities=["critique", "coding", "writing"],
        notes="Free-tier web chat. Strong at architecture review and careful code.",
    ),
    WorkerInfo(
        id="gemini",
        name="Gemini",
        url="https://gemini.google.com/app",
        capabilities=["research", "writing"],
        notes="Free-tier web chat. Strong at research collection and summaries.",
    ),
    WorkerInfo(
        id="deepseek",
        name="DeepSeek",
        url="https://chat.deepseek.com/",
        capabilities=["coding", "critique"],
        notes="Free-tier web chat. Strong at implementation drafts.",
    ),
    WorkerInfo(
        id="grok",
        name="Grok",
        url="https://grok.com/",
        capabilities=["research", "writing"],
        live=False,
        notes="Registry stub — not a live MVP adapter.",
    ),
    WorkerInfo(
        id="lovable",
        name="Lovable",
        url="https://lovable.dev/",
        capabilities=["coding"],
        live=False,
        notes="Registry stub — design/app builder later.",
    ),
    WorkerInfo(
        id="canva",
        name="Canva",
        url="https://www.canva.com/",
        capabilities=["writing"],
        live=False,
        notes="Registry stub — visual design later.",
    ),
    WorkerInfo(
        id="figma",
        name="Figma",
        url="https://www.figma.com/",
        capabilities=["writing"],
        live=False,
        notes="Registry stub — UI design later.",
    ),
)

_BY_ID = {w.id: w for w in WORKERS}

CAPABILITY_PREFERENCE: dict[Capability, list[str]] = {
    "research": ["gemini", "chatgpt", "claude"],
    "writing": ["chatgpt", "claude", "gemini"],
    "coding": ["deepseek", "claude", "chatgpt"],
    "critique": ["claude", "deepseek", "chatgpt"],
}


def get_worker(worker_id: str) -> WorkerInfo | None:
    return _BY_ID.get(worker_id)


def live_workers() -> list[WorkerInfo]:
    return [w for w in WORKERS if w.live]


def workers_for_capability(capability: Capability) -> list[WorkerInfo]:
    ordered: list[WorkerInfo] = []
    seen: set[str] = set()
    for worker_id in CAPABILITY_PREFERENCE.get(capability, []):
        worker = _BY_ID.get(worker_id)
        if worker and worker.live and worker_id not in seen:
            ordered.append(worker)
            seen.add(worker_id)
    for worker in live_workers():
        if capability in worker.capabilities and worker.id not in seen:
            ordered.append(worker)
            seen.add(worker.id)
    # A signed-in worker can still finish the task when the preferred models
    # are logged out, rate-limited, or blocked.
    for worker in live_workers():
        if worker.id not in seen:
            ordered.append(worker)
            seen.add(worker.id)
    return ordered
