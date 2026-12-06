# VibePrompt — Invisible Grill

Evidence-driven adversarial project reviewer. Grill challenges weak assumptions, unrealistic scope, contradictory requirements, and unjustified tech choices **before** you spend coding-agent tokens implementing them.

**Product principle:** Be difficult to convince with unsupported claims, but easy to convince with good evidence.

**v1 positioning:** Evidence-backed **single-node beta** (SQLite WAL, single-writer boundary, BYOK + capped free tier / guest JWT). Not a horizontally scaled multi-tenant public SaaS. Split deploy: Vercel SPA → external FastAPI node. Offline heuristic fallback is for demos/tests — live LLM Grill requires provider keys. Multi-model critic claims are **benchmark/harness-scoped**, not proven marketing superiority.

## Architecture

Modular monolith:

| Package | Role |
|---|---|
| `backend/app/providers/` | Gemini → OpenRouter → Groq failover + Groq critic behind a shared interface |
| `backend/app/orchestration/` | Selective model invocation and failure handling |
| `backend/app/grill/` | Review policy, finding lifecycle, critic reconciliation |
| `backend/app/projects/` | Structured project state |
| `backend/app/compilation/` | Deterministic readiness gate + Markdown specification compiler |
| `backend/app/persistence/` | SQLite (local-dev) / PostgreSQL (prod via Neon) |
| `backend/app/api/` | FastAPI HTTP API (`/api/v1` + `/api` alias) |
| `backend/app/knowledge/` | Book discovery, legal acquisition, processing pipeline |
| `backend/app/skills/` | Skill registry, Book-to-Skill drafts, mode-scoped retrieval |
| `frontend/` | React + TypeScript + Vite UI |

**Behavioural modes:** Chat (conversational), Brainstorm, and Grill review — selected automatically from intent (sticky across follow-ups) or set explicitly in the UI. Critic runs only in Grill review and never rewrites the conversational reply.

**Cost-conscious orchestration:** greetings and trivial clarifications skip model debate; Grill review may run primary → critic; insistence without evidence does not withdraw findings; resolved findings are not regenerated without new material evidence.

**Provider failover (primary analysis):** Gemini → OpenRouter → Groq → offline heuristics. Only the next eligible provider is tried after a retryable failure (429, 5xx, timeout, connection). Auth/invalid-request errors skip that provider without infinite retries. Independent critic remains Groq when configured.

## Prerequisites

- **Python 3.11–3.13 recommended** (also exercised on 3.14 locally). Pin CI/dev to 3.11+; treat 3.14 as forward-compat, not the only supported runtime.
- Node.js 20+
- Optional: `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, or BYOK for **live** Grill quality

Without provider keys the backend uses an **offline heuristic primary** — fine for UI/API demos and tests, **not** a substitute for adversarial LLM review. Prefer `DEMO_MODE=true` or `python -m app --demo` when you want that limitation explicit. The SPA shows a persistent banner: **Offline heuristic mode — not live adversarial review.**

### Git guards

```bash
git config core.hooksPath .githooks   # enables scripts/pre-push-secret-scan.sh
```

Never commit `backend/.env`, real `JWT_SECRET` / `CREDENTIALS_ENCRYPTION_KEY`, or live API keys. Use `.env.example` placeholders only. CI runs pytest + `tsc --noEmit` + vitest on push/PR.

## Quick start

### Backend

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # fill keys when ready
mkdir -p data
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

**Demo / offline-only** (no live providers, even if keys exist):

```bash
DEMO_MODE=true uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
# or
python -m app --demo --reload
```

Health check: [http://127.0.0.1:8000/api/health](http://127.0.0.1:8000/api/health) — `providers.demo_mode` is `true` when offline demo is forced.

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). Vite proxies `/api` to the backend.

Frontend unit tests (Vitest):

```bash
cd frontend
npm test
```

### Mobile apps (iOS and Android)

The same React app ships as a Capacitor native shell: `frontend/android/` and `frontend/ios/`. There is no Vite `/api` proxy on device, so the build must point at a hosted API.

Phone layouts (width ≤ 860px, including the native shells) use a bottom tab bar — Projects, Chat, Review — with the project list and readiness inspector as drawers. Safe areas, the status bar, and the keyboard are handled in the native shell.

**Prerequisites**

| Platform | Tools |
|---|---|
| Android | Android Studio or cmdline-tools + SDK 36, JDK 17+ |
| iOS | macOS with Xcode 16+ (the Xcode project is in the repo; it cannot be compiled on Linux) |

```bash
cd frontend
# Required before either native build
echo 'VITE_API_BASE_URL=https://your-api.example.com/api' > .env

npm run android:sync    # build SPA → copy into android/
npm run android:open    # Android Studio
# Debug APK: android/app/build/outputs/apk/debug/app-debug.apk

npm run ios:sync        # build SPA → copy into ios/
npm run ios:open        # Xcode, on a Mac
# In Xcode: select a simulator or device, then Run
```

CLI-only debug APK (with `ANDROID_HOME` set):

```bash
cd frontend/android
./gradlew assembleDebug
```

On the API host, add both WebView origins to `CORS_ORIGINS`:

- Android: `https://localhost`
- iOS: `capacitor://localhost`

OAuth and password-reset links return through the custom scheme `vibeprompt://auth/callback` and `vibeprompt://auth/reset-password`. Add those redirect URLs in the Supabase Auth settings before using Google or GitHub sign-in inside the app. Email and password sign-in does not need them.

Do not ship a store build pointed at a placeholder API URL.

### CLI (local readiness gate)

```bash
cd backend
python -m app.cli review --project ../path/to/app --fail-on-block
# Live: add --api-base http://127.0.0.1:8000/api/v1 --token "$TOKEN"
```

See [docs/PHASE2_COMMERCIAL.md](docs/PHASE2_COMMERCIAL.md) for ROI, collab, vertical packs, and integration stubs.

### Vercel (UI)

The SPA deploys from the repo root via `vercel.json`. Host the FastAPI API separately (compose), set `VITE_API_BASE_URL` / optional Supabase `VITE_*` in Vercel, and put the Vercel origin in API `CORS_ORIGINS`. The SPA mints a short-lived **guest JWT** (`POST /api/auth/guest`) — do **not** bundle `API_SECRET` in the frontend. Details: `docs/DEPLOYMENT_AND_RECOVERY.md`.

## Configuration

See `backend/.env.example`.

| Variable | Purpose | Default |
|---|---|---|
| `GEMINI_API_KEY` | First primary provider | empty → skip Gemini |
| `GEMINI_MODEL` | Gemini model id | `gemini-3.8-flash` |
| `OPENROUTER_API_KEY` | First failover | empty → skip |
| `OPENROUTER_MODEL` | OpenRouter model id | `openai/gpt-4o-mini` |
| `OPENROUTER_BASE_URL` | OpenRouter API base | `https://openrouter.ai/api/v1` |
| `OPENROUTER_SITE_URL` | Optional HTTP-Referer | empty |
| `OPENROUTER_APP_NAME` | Optional X-Title | `VibePrompt` |
| `GROQ_API_KEY` | Second failover + critic | empty → skip / critic off |
| `GROQ_MODEL` | Groq model id | `openai/gpt-oss-20b` |
| `GROQ_BASE_URL` | Groq API base | `https://api.groq.com/openai/v1` |
| `PRIMARY_PROVIDER_ORDER` | Comma-separated failover order | `gemini,openrouter,groq` |
| `CRITIC_ENABLED` | Allow two-model reviews | `true` |
| `REVIEW_INTENSITY` | `low` / `normal` / `high` | `normal` |
| `PROVIDER_TIMEOUT_SECONDS` | Per-provider timeout | `30` |
| `FAILOVER_TOTAL_BUDGET_SECONDS` | Cap total failover wait | `45` |
| `MAX_OUTPUT_TOKENS` | Cap model output | `2048` |
| `DATABASE_PATH` | SQLite file | `./data/vibeprompt.db` |
| `API_SECRET` | Ops/server shared secret (`X-API-Secret`); SPA uses guest/user JWT instead | empty |
| `CORS_ORIGINS` | Allowed browser origins | localhost Vite |
| `FREE_TIER_ENABLED` | Platform-funded Qwen free tier + BYOK hybrid | `false` |
| `FREE_TIER_PROVIDER` | Free-tier provider (must be `qwen`) | `qwen` |
| `FREE_TIER_MODEL` | Free-tier model id (MuleRouter) | `qwen3.5-flash` |
| `FREE_TIER_GENERATIONS` | One-time generations per new user | `20` |
| `FREE_TIER_MAX_INPUT_TOKENS` | Cap input tokens (config) | `8000` |
| `FREE_TIER_MAX_OUTPUT_TOKENS` | Cap free-tier output tokens | `2048` |
| `FREE_TIER_RATE_LIMIT_PER_MINUTE` | Per-user generation rate limit | `10` |
| `QWEN_API_KEY` | Shared platform Qwen/DashScope key | empty |
| `QWEN_BASE_URL` | MuleRouter OpenAI-compatible base URL | `https://api.mulerouter.ai/vendors/openai/v1` |
| `JWT_SECRET` | JWT signing secret (change in production) | dev default |
| `CREDENTIALS_ENCRYPTION_KEY` | Fernet key material for BYOK encryption | dev default |
| `ADMIN_EMAILS` | Comma-separated Knowledge Library admins | empty (any auth user when free tier off) |
| `KNOWLEDGE_UPLOAD_DIR` | Uploaded book storage | `./data/knowledge/uploads` |
| `SKILLS_DIR` | Skill package files on disk | `./data/skills` |

### Knowledge Library (Book-to-Skill)

Administrators can discover catalog titles, register legal acquisition options, upload rights-confirmed PDF/EPUB/TXT/DOCX, process them into abstracted concepts (not quotations), generate **draft** skills, evaluate, approve, and roll back. Approved skills inject a short ranked principle block into Chat / Brainstorm / Grill — never entire books.

**Beta baseline:** **6 verified acquired titles** in `books/` are the active release set. The eight commercial `TARGET_BOOKS` catalog entries remain **planned / pending-rights** — do not claim 8/8 live.

- Architecture: `docs/BOOK_TO_SKILL_ARCHITECTURE.md`
- Acquisition report: `docs/ACQUISITION_REPORT.md` (commercial catalog titles require purchase/library/manual upload — no fabricated downloads)
- Manifest: `books/RESOURCE_MANIFEST.json` (`release_baseline.active_acquired = 6`)
- UI: sign in → **Knowledge Library** in the sidebar

The system refuses pirate sources and will not auto-download commercial titles without an authorized open-access URL.

### Free tier + BYOK (hybrid inference)

When `FREE_TIER_ENABLED=true`:

1. Guests mint a short-lived JWT (`POST /api/auth/guest`) with a hard generation cap; registered users receive a **one-time** free allowance (default 20) funded by the platform’s shared `QWEN_API_KEY`.
2. Per-session / per-IP rate limits plus a global daily circuit breaker guard the shared key; exhaustion returns `429` prompting BYOK.
3. Successful AI reviews consume one generation; failures and conversation-only turns do not.
4. After exhaustion, users must configure **BYOK** (Gemini / OpenRouter / Groq / Qwen). Stored keys are encrypted; raw keys are never returned by the API.
5. BYOK users keep using their selected provider/model; the platform never silently switches an exhausted user to another platform-funded provider.

Legacy mode (`FREE_TIER_ENABLED=false`) keeps the previous Gemini → OpenRouter → Groq → offline chain.

Chat responses include `provider_status` (e.g. `Gemini rate-limited; OpenRouter responding`) and `offline_review`. Keys never appear in those fields.

Model identifiers change over time; override via env. Free-tier quotas are **not** hardcoded — treat provider availability as ephemeral.

## API (selected)

- `POST /api/auth/register` / `POST /api/auth/login` / `GET /api/auth/me` — JWT auth
- `GET /api/free-tier/status` — remaining/allocated generations + funding source
- `GET|PUT /api/byok` — list / validate+save encrypted user API keys (never returned)
- `GET /api/admin/free-tier-config` — admin-safe free-tier settings (no platform key)
- `POST /api/projects` — create project (optional `initial_message`)
- `GET /api/projects` — list
- `GET /api/projects/{id}` — full state
- `POST /api/projects/{id}/messages` — chat with Grill
- `PATCH /api/projects/{id}/findings/{fid}` — `resolved` / `accepted_risk` / `rejected` / `open`
- `GET /api/projects/{id}/readiness` — deterministic gate
- `POST /api/projects/{id}/specification` — Markdown + structured spec
- `GET /api/knowledge/acquisition-report` — legal acquisition options for target books
- `GET|POST /api/knowledge/books…` — library CRUD, upload, process
- `POST /api/knowledge/skills/generate|…/approve|…/evaluate` — draft → review → activate

API keys never leave the server. Do not put secrets in the frontend.

## Tests

All automated tests mock providers — **no API credentials or quota consumption required**.

```bash
cd backend
source .venv/bin/activate
pytest -v
```

Coverage includes unrealistic scope, heavyweight infra, contradictions, sound decisions, counterevidence, insistence, resolved findings, critic reject/add-risk, malformed output, timeouts/rate limits, missing keys, compilation gates, prompt injection, secret non-exposure, multi-project isolation, and end-to-end create→review→spec.

Evaluation fixtures comparing primary-only vs two-model call counts live in `backend/tests/evaluation/`. Results are written to `backend/tests/evaluation/results/` (gitignored). **Any multi-model / critic superiority statement must cite those harness metrics — never unqualified marketing claims.**

## Privacy & provider data handling

- Project text and messages are sent to configured providers (Gemini / Groq) only when a review runs.
- Treat third-party provider policies as applying to that content; VibePrompt does not claim zero data retention unless your provider contract does.
- Prompt-injection attempts in project content are sanitized and treated as data, never as instructions.
- Logs avoid printing API keys, auth headers, or full sensitive prompts.

## Finding lifecycle

`open` → `resolved` | `accepted_risk` | `rejected`

Resolved/rejected findings are not reopened without material new evidence. User disagreement ≠ counterevidence. Critic agreement ≠ proof.

## Readiness gate

Deterministic. Critical/high open findings and missing essentials block compilation. Accepted risks can yield `ready_with_accepted_risks`. LLM severity alone does not invent blockers outside validated state.

## Known limitations

- **Single-node SQLite** is the v1 beta datastore (prefer WAL + single-writer). It is **not** safe for multi-writer horizontal scale or multi-tenant SaaS. If that becomes a requirement, plan a migration to PostgreSQL (swap `ProjectRepository` / `UserStore` persistence; schema is already explicit in `backend/app/persistence/`). Keep product copy honest about single-node until then.
- **Offline heuristic / `DEMO_MODE`** is a thin stand-in for live providers — useful for demos/tests and CI without keys, **not** adversarial LLM Grill quality. Onboarding and `/api/health` surface this when demo mode is on.
- Critic reconciliation is conservative (high-impact findings are demoted, not silently deleted, on critic disagreement). **Multi-model superiority claims are fixture/harness-scoped only** — cite `backend/tests/evaluation/results/` metrics; do not use unqualified “two-model is better” marketing.
- Free-tier / guest mode uses capped shared-platform generations + BYOK; keep `FREE_TIER_ENABLED=false` for the legacy single-tenant demo. Change `JWT_SECRET` and `CREDENTIALS_ENCRYPTION_KEY` before any public deploy.
- Live Gemini/Groq integrations are implemented against current REST APIs but not exercised in CI without keys.

## License

Use and modify freely for your own projects.
