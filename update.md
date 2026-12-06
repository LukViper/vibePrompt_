# VibePrompt — Update Guide

This document covers two things:

1. **Setup guide for users** — get the backend, frontend, and mobile APK running locally.
2. **Adding an API from any platform** — wire a new LLM provider (or any OpenAI-compatible platform) into the provider failover chain.

> Project: **VibePrompt — Invisible Grill** — evidence-driven adversarial project reviewer.
> Backend: Python/FastAPI (`backend/`). Frontend: React + Vite (`frontend/`). Mobile: Capacitor iOS and Android (`frontend/ios/`, `frontend/android/`).

---

## 1. Setup guide for users

### Prerequisites

| Tool | Version | Notes |
|------|---------|-------|
| Python | 3.11–3.13 (3.14 forward-compat) | Backend |
| Node.js | 20+ | Frontend |
| pip / venv | bundled with Python | Backend deps |
| npm / pnpm | bundled with Node | Frontend deps |
| Android Studio / SDK 36 + JDK 17+ | optional | Android APK / AAB |
| Xcode 16+ on macOS | optional | iOS build only |

No provider API keys are required to run locally — the backend falls back to an **offline heuristic Grill** (`DEMO_MODE`). Live adversarial review requires at least one provider key (Gemini / OpenRouter / Groq / Qwen).

---

### Backend setup

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env             # edit .env with your keys when ready
mkdir -p data
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Verify: `http://127.0.0.1:8000/api/health` returns JSON including `providers.demo_mode`.

#### Demo / offline-only (no live providers, even if keys exist)

```bash
DEMO_MODE=true uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
# or
python -m app --demo --reload
```

The SPA shows a persistent banner: **Offline heuristic mode — not live adversarial review.**

---

### Frontend setup

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` to `http://localhost:5173` → backend.

Frontend unit tests (Vitest):

```bash
cd frontend
npm test
```

Type check:

```bash
cd frontend
npx tsc --noEmit
```

---

### Mobile apps (iOS and Android)

The React SPA is wrapped with Capacitor for both platforms. The native apps talk to your **hosted API** over HTTPS — there is no Vite `/api` proxy on device. Phone width uses a bottom tab bar (Projects, Chat, Review).

```bash
cd frontend
# Point at your live API (required for both apps)
echo 'VITE_API_BASE_URL=https://your-api.example.com/api' > .env

npm run android:sync          # build SPA → copy into android/
npm run android:open          # opens Android Studio
# Debug APK: android/app/build/outputs/apk/debug/app-debug.apk

npm run ios:sync              # build SPA → copy into ios/
npm run ios:open              # opens Xcode (macOS only)
```

CLI-only debug APK (with SDK installed and `ANDROID_HOME` set):

```bash
cd frontend/android
./gradlew assembleDebug
```

iOS compilation needs a Mac with Xcode. The Xcode project itself is in `frontend/ios/` and can be synced from any OS.

On the API host, add both WebView origins to `CORS_ORIGINS`: `https://localhost` (Android) and `capacitor://localhost` (iOS). Register `vibeprompt://auth/callback` and `vibeprompt://auth/reset-password` as Supabase redirect URLs so Google, GitHub, and password-reset links return to the app. Do not ship a store build pointed at placeholder URLs.

---

### CLI (local readiness gate)

```bash
cd backend
source .venv/bin/activate
python -m app.cli review --project ../path/to/app --fail-on-block
# Live: add --api-base http://127.0.0.1:8000/api/v1 --token "$TOKEN"
```

---

### Running tests

Backend tests mock providers — no API credentials or quota consumption required:

```bash
cd backend
source .venv/bin/activate
pytest -v
```

CI runs pytest + `tsc --noEmit` + vitest on push/PR.

---

### Git hooks (secret scan)

Enable the pre-push secret guard so real keys are never committed:

```bash
git config core.hooksPath .githooks
```

Never commit `backend/.env`, real `JWT_SECRET` / `CREDENTIALS_ENCRYPTION_KEY`, or live API keys. Use `.env.example` placeholders only.

---

### Key environment variables (backend, `.env`)

| Variable | Purpose | Default |
|----------|---------|---------|
| `DEMO_MODE` | Force offline-heuristic Grill | `false` |
| `GEMINI_API_KEY` | First primary provider | empty → skip |
| `GEMINI_MODEL` | Gemini model id | `gemini-3.8-flash` |
| `OPENROUTER_API_KEY` | First failover | empty → skip |
| `OPENROUTER_MODEL` | OpenRouter model id | `openai/gpt-4o-mini` |
| `OPENROUTER_BASE_URL` | OpenRouter API base | `https://openrouter.ai/api/v1` |
| `GROQ_API_KEY` | Second failover + critic | empty → skip |
| `GROQ_MODEL` | Groq model id | `openai/gpt-oss-20b` |
| `GROQ_BASE_URL` | Groq API base | `https://api.groq.com/openai/v1` |
| `PRIMARY_PROVIDER_ORDER` | Comma-separated failover order | `gemini,openrouter,groq` |
| `CRITIC_ENABLED` | Allow two-model reviews | `true` |
| `REVIEW_INTENSITY` | `low` / `normal` / `high` | `normal` |
| `PROVIDER_TIMEOUT_SECONDS` | Per-provider timeout | `30` |
| `FAILOVER_TOTAL_BUDGET_SECONDS` | Cap total failover wait | `45` |
| `MAX_OUTPUT_TOKENS` | Cap model output | `2048` |
| `DATABASE_BACKEND` | `sqlite` (dev) / `postgres` (prod) | `sqlite` |
| `DATABASE_URL` | Postgres connection string (prod) | empty |
| `DATABASE_PATH` | SQLite file | `./data/vibeprompt.db` |
| `JWT_SECRET` | JWT signing secret | dev default |
| `CREDENTIALS_ENCRYPTION_KEY` | Fernet key material for BYOK | dev default |
| `CORS_ORIGINS` | Allowed browser origins | localhost Vite |
| `API_SECRET` | Ops/server shared secret (`X-API-Secret`) | empty |
| `APP_ENV` | `development` | `production` |

Change `JWT_SECRET` and `CREDENTIALS_ENCRYPTION_KEY` before any public deploy. Production requires `API_SECRET` and refuses insecure defaults.

Full list: `backend/.env.example`.

---

### Selected API endpoints

| Endpoint | Purpose |
|----------|---------|
| `POST /api/auth/register` / `POST /api/auth/login` / `GET /api/auth/me` | JWT auth |
| `GET /api/free-tier/status` | Remaining/allocated generations + funding source |
| `GET|PUT /api/byok` | List / validate+save encrypted user API keys (never returned) |
| `POST /api/projects` | Create project (optional `initial_message`) |
| `GET /api/projects` | List projects |
| `GET /api/projects/{id}` | Full project state |
| `POST /api/projects/{id}/messages` | Chat with Grill |
| `PATCH /api/projects/{id}/findings/{fid}` | `resolved` / `accepted_risk` / `rejected` / `open` |
| `GET /api/projects/{id}/readiness` | Deterministic readiness gate |
| `POST /api/projects/{id}/specification` | Markdown + structured spec |

API keys never leave the server. Do not put secrets in the frontend.

---

## 2. Adding an API from any platform

VibePrompt routes LLM calls through a **provider abstraction** (`ModelProvider` in `backend/app/providers/base.py`). Any platform that speaks an HTTP chat/completions API can be added as a provider and dropped into the failover chain (`PRIMARY_PROVIDER_ORDER`) or used as the **critic** (`CRITIC_PROVIDER_ORDER`).

The existing chain is:

```
Gemini → OpenRouter → Groq → offline heuristics
```

Optional primary: add `qwen` to `PRIMARY_PROVIDER_ORDER` to include platform Qwen.

Critic candidates (`CRITIC_PROVIDER_ORDER`, default `groq,qwen`): first available eligible provider wins. Gemini and OpenRouter are not used as independent critics in this deployment.

### Step 1 — Implement the provider adapter

Create a new file, e.g. `backend/app/providers/yourplatform.py`, subclassing `ModelProvider`:

```python
"""YourPlatform provider adapter."""

from __future__ import annotations

from typing import Any

from app.providers.base import (
    CandidateFinding,
    CriticReview,
    GenerationSettings,
    ModelProvider,
    PrimaryAnalysis,
    ProviderError,
    ProviderErrorKind,
)


class YourPlatformProvider(ModelProvider):
    name = "yourplatform"

    def __init__(
        self,
        api_key: str,
        model: str,
        *,
        base_url: str = "https://api.yourplatform.com/v1",
        timeout: float = 30.0,
        max_output_tokens: int | None = 2048,
        max_retries: int = 1,
    ) -> None:
        self.api_key = api_key
        self.model = model
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.max_output_tokens = max_output_tokens
        self.max_retries = max_retries
        self._configured = bool(api_key)

    def is_available(self) -> bool:
        return self._configured

    async def analyze_primary(
        self,
        *,
        project_snapshot: dict[str, Any],
        user_message: str,
        conversation_tail: list[dict[str, str]],
        behavioural_mode: str = "conversational",
        generation: GenerationSettings | None = None,
    ) -> PrimaryAnalysis:
        if not self._configured:
            raise ProviderError(ProviderErrorKind.AUTH, "YourPlatform API key missing")

        # 1. Build the chat payload from project_snapshot, user_message, conversation_tail
        # 2. POST to {base_url}/chat/completions with Authorization: Bearer <api_key>
        # 3. On timeout → ProviderError(ProviderErrorKind.TIMEOUT, ...)
        #    On 401/403 → ProviderError(ProviderErrorKind.AUTH, ...)
        #    On 429 → ProviderError(ProviderErrorKind.RATE_LIMIT, ..., retry_after=...)
        #    On 400 → ProviderError(ProviderErrorKind.INVALID_REQUEST, ...)
        #    On 5xx → ProviderError(ProviderErrorKind.UNAVAILABLE, ...)
        # 4. Parse the JSON response into a PrimaryAnalysis (reply, intent, findings, state_patch)
        # 5. Return PrimaryAnalysis(...)
        raise NotImplementedError

    async def critique(
        self,
        *,
        project_snapshot: dict[str, Any],
        user_message: str,
        candidate_findings: list[CandidateFinding],
        primary_reply: str,
        generation: GenerationSettings | None = None,
    ) -> CriticReview:
        if not self._configured:
            raise ProviderError(ProviderErrorKind.AUTH, "YourPlatform API key missing")

        # Build a critic prompt that asks the model to agree/disagree/revise/add_risk
        # for each candidate finding, then parse into CriticReview.
        raise NotImplementedError
```

**Mapping rules** — adapt to your platform's API shape:

| VibePrompt concept | Typical platform field |
|--------------------|------------------------|
| API key | `Authorization: Bearer <key>` header |
| Model id | `model` in request body |
| Temperature | `temperature` |
| Max output tokens | `max_tokens` / `max_completion_tokens` |
| Top-p | `top_p` |
| System + user messages | `messages: [{role, content}]` |
| Rate limit | HTTP 429 + `Retry-After` header |
| Auth failure | HTTP 401 / 403 |

Reuse `backend/app/providers/openai_compat.py` if your platform is OpenAI-compatible (most are — you may only need to register it, see below).

### Step 2 — Register in the factory

Edit `backend/app/providers/factory.py`:

1. Import your provider class.
2. Add a branch in `_build_named_provider()` so the primary chain can build it.
3. Add a branch in `build_critic_provider()` if it should be eligible as a critic.

Example:

```python
from app.providers.yourplatform import YourPlatformProvider  # new import


def _build_named_provider(name: str, settings: Settings) -> ModelProvider | None:
    ...
    if name == "yourplatform":
        return YourPlatformProvider(
            settings.yourplatform_api_key,
            settings.yourplatform_model,
            base_url=settings.yourplatform_base_url,
            timeout=timeout,
            max_output_tokens=tokens,
            max_retries=retries,
        )
    return None
```

And in `build_critic_provider()`:

```python
    if name == "yourplatform":
        return YourPlatformProvider(
            settings.yourplatform_api_key,
            model,
            base_url=settings.yourplatform_base_url,
            timeout=timeout,
            max_output_tokens=tokens,
            max_retries=retries,
            supports_primary=False,
            supports_critic=True,
        )
```

### Step 3 — Add configuration to `.env` / `.env.example`

Add your platform's settings next to the existing provider block:

```ini
# YourPlatform
YOURPLATFORM_API_KEY=
YOURPLATFORM_MODEL=your-default-model
YOURPLATFORM_BASE_URL=https://api.yourplatform.com/v1
```

Then add `settings` fields in `backend/app/config.py` (or wherever `Settings` is defined) so `settings.yourplatform_api_key`, etc., resolve.

### Step 4 — Add to the failover order

In `.env`:

```ini
PRIMARY_PROVIDER_ORDER=gemini,openrouter,groq,yourplatform
CRITIC_PROVIDER_ORDER=groq,qwen,yourplatform
```

Allowed provider names are validated in `backend/app/providers/failover.py` (`ALLOWED_PROVIDERS` / `normalize_provider_order`). Add your platform name there if it is not already covered:

```python
ALLOWED_PROVIDERS = frozenset({"gemini", "openrouter", "groq", "qwen", "yourplatform"})
# If it can act as independent critic:
CRITIC_ELIGIBLE_PROVIDERS = frozenset({"groq", "qwen", "yourplatform"})
```

Also add your platform to `PROVIDER_DISPLAY` in `failover.py` so status messages show a friendly name:

```python
PROVIDER_DISPLAY = {
    "gemini": "Gemini",
    "openrouter": "OpenRouter",
    "groq": "Groq",
    "qwen": "Qwen",
    "yourplatform": "YourPlatform",
    "offline": "offline",
    "mock": "offline",
}
```

### Step 5 — Wire environment + secrets

```bash
cp .env.example .env
# edit .env and set YOURPLATFORM_API_KEY
```

Never commit real keys. Use `.env.example` placeholders only and enable the git secret-scan hook:

```bash
git config core.hooksPath .githooks
```

### Step 6 — Verify

1. Restart the backend: `uvicorn app.main:app --reload`.
2. Health check: `http://127.0.0.1:8000/api/health` — your platform should appear as configured (not `missing_credentials`) when the key is set.
3. Send a message through the UI or CLI and confirm the response comes from your platform (check `provider_status` in the chat reply).
4. Kill your platform's key temporarily and confirm failover moves to the next provider / offline heuristics instead of hanging.
5. Run the test suite: `cd backend && pytest -v` (tests mock providers; add a mock for your platform in `backend/app/providers/mock.py` if you want deterministic unit tests).

### OpenAI-compatible shortcut

If the platform is OpenAI-compatible (`/v1/chat/completions`, Bearer auth), reuse `openai_compat.py`:

```python
from app.providers.openai_compat import build_openai_compat_provider

if name == "yourplatform":
    return build_openai_compat_provider(
        settings.yourplatform_api_key,
        settings.yourplatform_model,
        name="yourplatform",
        base_url=settings.yourplatform_base_url,
        timeout=timeout,
        max_output_tokens=tokens,
        max_retries=retries,
        supports_primary=not for_critic,
        supports_critic=True,
    )
```

### BYOK (Bring Your Own Key) for end users

Users can store their own encrypted keys for any supported provider via:

```
PUT /api/byok   # body: {"provider": "yourplatform", "api_key": "..."}
GET /api/byok   # lists configured providers only (keys never returned)
```

Stored keys are encrypted at rest with `CREDENTIALS_ENCRYPTION_KEY`. Raw keys are never returned by the API. After platform-funded free-tier generations are exhausted, users are prompted to configure BYOK.

---

### Provider error kinds (use these in your adapter)

| Kind | When to raise | Failover behavior |
|------|---------------|-------------------|
| `timeout` | Request timed out | Try next provider; same-provider retry allowed |
| `rate_limit` | HTTP 429 / quota exhausted | Try next provider; bounded `Retry-After` retry allowed |
| `auth` | HTTP 401 / 403 / missing key | Try next provider (no infinite loop on one bad key) |
| `invalid_request` | HTTP 400 / malformed input | Try next provider |
| `unavailable` | HTTP 5xx / service down | Try next provider; same-provider retry allowed |
| `other` | Unexpected exception | Try next provider |

---

### Important product constraints

- **Single-node SQLite** is the v1 beta datastore. It is not safe for multi-writer horizontal scale or multi-tenant SaaS. Migrate to PostgreSQL (swap persistence in `backend/app/persistence/`) before public multi-tenant use.
- **Offline heuristic / `DEMO_MODE`** is a stand-in for live providers — useful for demos/tests/CI, not adversarial LLM Grill quality. Onboarding and `/api/health` surface this when demo mode is on.
- **No unqualified multi-model superiority claims.** Any "two-model is better" statement must cite harness metrics in `backend/tests/evaluation/results/`.
- **BYOK users keep using their selected provider/model** — the platform never silently switches an exhausted user to another platform-funded provider.

---

## Quick reference

```
Backend:    cd backend && source .venv/bin/activate && uvicorn app.main:app --reload
Frontend:   cd frontend && npm run dev
Tests:      cd backend && pytest -v        (frontend: npm test)
Health:     http://127.0.0.1:8000/api/health
UI:         http://localhost:5173
Add API:    backend/app/providers/<platform>.py → factory.py → .env → PRIMARY_PROVIDER_ORDER
BYOK:       PUT /api/byok   (encrypted, never returned)
```
