import { FormEvent, useState } from "react";
import { useEscapeKey } from "../hooks/useEscapeKey";
import type {
  ByokProvider,
  ChatExportResult,
  ImportSource,
  SpecificationResult,
} from "../types";

export const IMPORT_DUMP_PROMPT = `Summarize this project for implementation. Use these headings and only include facts we already decided:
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
Rejected approaches`;

const IMPORT_SOURCES: { id: ImportSource; label: string }[] = [
  { id: "chatgpt", label: "ChatGPT" },
  { id: "claude", label: "Claude" },
  { id: "gemini", label: "Gemini" },
  { id: "deepseek", label: "DeepSeek" },
  { id: "grok", label: "Grok" },
  { id: "other", label: "Other" },
];

const BYOK_PROVIDERS: { id: ByokProvider; label: string; defaultModel: string }[] = [
  { id: "qwen", label: "Qwen (MuleRouter)", defaultModel: "qwen3.5-flash" },
  { id: "gemini", label: "Google Gemini", defaultModel: "gemini-2.0-flash" },
  { id: "openrouter", label: "OpenRouter", defaultModel: "openai/gpt-4o-mini" },
  { id: "groq", label: "Groq", defaultModel: "openai/gpt-oss-20b" },
];

const PROVIDER_KEY_LINKS: Record<ByokProvider, { href: string; label: string }> = {
  qwen: {
    href: "https://bailian.console.alibabacloud.com/?apiKey=1",
    label: "Get Qwen API key ↗",
  },
  gemini: {
    href: "https://aistudio.google.com/app/apikey",
    label: "Get Google AI Studio key ↗",
  },
  openrouter: {
    href: "https://openrouter.ai/settings/keys",
    label: "Get OpenRouter key ↗",
  },
  groq: {
    href: "https://console.groq.com/keys",
    label: "Get Groq API key ↗",
  },
};

export { BYOK_PROVIDERS };

type AuthProps = {
  mode: "login" | "register";
  email: string;
  password: string;
  busy: boolean;
  onEmail: (v: string) => void;
  onPassword: (v: string) => void;
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
};

export function AuthModal({
  mode,
  email,
  password,
  busy,
  onEmail,
  onPassword,
  onClose,
  onSubmit,
}: AuthProps) {
  useEscapeKey(onClose);
  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={onSubmit}>
        <h3>{mode === "register" ? "Create account" : "Sign in"}</h3>
        <label htmlFor="auth-email">Email</label>
        <input
          id="auth-email"
          type="email"
          value={email}
          onChange={(e) => onEmail(e.target.value)}
          required
          autoFocus
        />
        <label htmlFor="auth-password">Password</label>
        <input
          id="auth-password"
          type="password"
          value={password}
          onChange={(e) => onPassword(e.target.value)}
          required
          minLength={8}
        />
        <div className="modal-actions">
          <button className="btn btn-ghost" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" type="submit" disabled={busy}>
            {mode === "register" ? "Register" : "Sign in"}
          </button>
        </div>
      </form>
    </div>
  );
}

type CreateProps = {
  name: string;
  objective: string;
  message: string;
  busy: boolean;
  onName: (v: string) => void;
  onObjective: (v: string) => void;
  onMessage: (v: string) => void;
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
};

export function CreateProjectModal({
  name,
  objective,
  message,
  busy,
  onName,
  onObjective,
  onMessage,
  onClose,
  onSubmit,
}: CreateProps) {
  useEscapeKey(onClose);
  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <form
        className="modal"
        style={{ width: "min(480px, 100%)" }}
        onClick={(e) => e.stopPropagation()}
        onSubmit={onSubmit}
      >
        <h3>New project</h3>
        <label htmlFor="name">Project name</label>
        <input
          id="name"
          value={name}
          onChange={(e) => onName(e.target.value)}
          required
          autoFocus
        />
        <label htmlFor="objective">1 · Problem</label>
        <textarea
          id="objective"
          rows={2}
          value={objective}
          onChange={(e) => onObjective(e.target.value)}
          placeholder="Who is stuck, and what outcome do they need?"
        />
        <label htmlFor="initial">2–3 · Target stack & constraints</label>
        <textarea
          id="initial"
          rows={4}
          value={message}
          onChange={(e) => onMessage(e.target.value)}
          placeholder={"Target stack: …\nConstraints: …"}
        />
        <div className="modal-actions">
          <button className="btn btn-ghost" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" type="submit" disabled={busy}>
            Create
          </button>
        </div>
      </form>
    </div>
  );
}

type ImportProps = {
  busy: boolean;
  onClose: () => void;
  onSubmit: (body: {
    transcript: string;
    name?: string;
    source: ImportSource;
  }) => void;
};

export function ImportProjectModal({ busy, onClose, onSubmit }: ImportProps) {
  const [name, setName] = useState("");
  const [source, setSource] = useState<ImportSource>("chatgpt");
  const [transcript, setTranscript] = useState("");
  const [copied, setCopied] = useState(false);
  useEscapeKey(onClose);

  async function copyPrompt() {
    await navigator.clipboard.writeText(IMPORT_DUMP_PROMPT);
    setCopied(true);
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    setTranscript(text);
    if (!name.trim()) {
      setName(file.name.replace(/\.(txt|md|json)$/i, ""));
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <form
        className="modal import-modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (!transcript.trim()) return;
          onSubmit({
            transcript: transcript.trim(),
            name: name.trim() || undefined,
            source,
          });
        }}
      >
        <h3>Import from another AI chat</h3>
        <p className="muted import-lead">
          Paste a ChatGPT, Claude, Gemini, or other planning chat. VibePrompt extracts
          the project record so you can Self-Orchestrate from those details.
        </p>
        <label htmlFor="import-source">Source</label>
        <select
          id="import-source"
          value={source}
          onChange={(e) => setSource(e.target.value as ImportSource)}
        >
          {IMPORT_SOURCES.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
        <label htmlFor="import-name">Project name (optional)</label>
        <input
          id="import-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Taken from the chat if blank"
        />
        <label htmlFor="import-transcript">Chat transcript</label>
        <textarea
          id="import-transcript"
          rows={10}
          value={transcript}
          onChange={(e) => setTranscript(e.target.value)}
          placeholder="Paste the conversation, or upload a .txt / .md / .json export"
          required
        />
        <label htmlFor="import-file">Or upload a file</label>
        <input
          id="import-file"
          type="file"
          accept=".txt,.md,.json,text/plain,application/json"
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
        <p className="hint">
          Labeled headings extract most reliably. If the chat is unstructured, copy the
          dump prompt into that AI first, then paste the summary here.
        </p>
        <div className="modal-actions import-actions">
          <button className="btn btn-ghost" type="button" onClick={() => void copyPrompt()}>
            {copied ? "Dump prompt copied" : "Copy dump prompt"}
          </button>
          <button className="btn btn-ghost" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" type="submit" disabled={busy || !transcript.trim()}>
            {busy ? "Importing…" : "Import project"}
          </button>
        </div>
      </form>
    </div>
  );
}

type RenameProps = {
  currentName: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (name: string) => void;
};

export function RenameProjectModal({ currentName, busy, onClose, onSubmit }: RenameProps) {
  const [name, setName] = useState(currentName);
  useEscapeKey(onClose);
  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <form
        className="modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onSubmit(name.trim());
        }}
      >
        <h3>Rename project</h3>
        <label htmlFor="rename-project">Project name</label>
        <input
          id="rename-project"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          autoFocus
        />
        <div className="modal-actions">
          <button className="btn btn-ghost" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" type="submit" disabled={busy || !name.trim()}>
            Save
          </button>
        </div>
      </form>
    </div>
  );
}

type DeleteProps = {
  projectName: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
};

export function DeleteProjectModal({ projectName, busy, onClose, onConfirm }: DeleteProps) {
  useEscapeKey(onClose);
  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-labelledby="delete-project-title">
        <h3 id="delete-project-title">Delete project</h3>
        <p>
          Delete <strong>{projectName}</strong>? It disappears from the project list.
        </p>
        <div className="modal-actions">
          <button className="btn btn-ghost" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-danger" type="button" disabled={busy} onClick={onConfirm}>
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

type ByokProps = {
  provider: ByokProvider;
  model: string;
  apiKey: string;
  baseUrl: string;
  remaining: number | null;
  allocated: number | null;
  connected: boolean;
  busy: boolean;
  onProvider: (p: ByokProvider, defaultModel: string) => void;
  onModel: (v: string) => void;
  onKey: (v: string) => void;
  onBaseUrl: (v: string) => void;
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
};

export function ByokModal({
  provider,
  model,
  apiKey,
  baseUrl,
  remaining,
  allocated,
  connected,
  busy,
  onProvider,
  onModel,
  onKey,
  onBaseUrl,
  onClose,
  onSubmit,
}: ByokProps) {
  useEscapeKey(onClose);
  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <form
        className="modal byok-modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={onSubmit}
      >
        <h3>API configuration</h3>
        <p className="muted" style={{ marginTop: 0 }}>
          Your API key is encrypted at rest and never returned by the API.
        </p>

        <p className="field-label">Provider</p>
        <div className="provider-chips" role="group" aria-label="Provider">
          {BYOK_PROVIDERS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`provider-chip ${provider === p.id ? "active" : ""}`}
              onClick={() => onProvider(p.id, p.defaultModel)}
            >
              {p.label.split(" ")[0]}
            </button>
          ))}
        </div>

        <label htmlFor="byok-model">Model</label>
        <input
          id="byok-model"
          value={model}
          onChange={(e) => onModel(e.target.value)}
          required
        />
        <div className="byok-key-label-row">
          <label htmlFor="byok-key">API key</label>
          <a
            className="byok-key-console-link"
            href={PROVIDER_KEY_LINKS[provider].href}
            target="_blank"
            rel="noopener noreferrer"
          >
            {PROVIDER_KEY_LINKS[provider].label}
          </a>
        </div>
        <input
          id="byok-key"
          type="password"
          value={apiKey}
          onChange={(e) => onKey(e.target.value)}
          required
          minLength={8}
          autoComplete="off"
        />
        <label htmlFor="byok-base">Base URL (optional)</label>
        <input
          id="byok-base"
          value={baseUrl}
          onChange={(e) => onBaseUrl(e.target.value)}
          placeholder="Leave blank for provider default"
        />

        <div className={`connection-status ${connected ? "ok" : ""}`}>
          <span className="dot" />
          {connected
            ? `Connected · ${remaining ?? "—"} / ${allocated ?? "—"} free generations remaining`
            : "Not connected — validate a key to continue after free tier"}
        </div>

        <div className="modal-actions">
          <button className="btn btn-ghost" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" type="submit" disabled={busy}>
            Validate &amp; save
          </button>
        </div>
      </form>
    </div>
  );
}

type SpecProps = {
  spec: SpecificationResult;
  onClose: () => void;
};

type ChatExportProps = {
  chatExport: ChatExportResult;
  onClose: () => void;
};

export function ChatExportModal({ chatExport, onClose }: ChatExportProps) {
  const [copied, setCopied] = useState(false);
  useEscapeKey(onClose);

  async function copyMarkdown() {
    await navigator.clipboard.writeText(chatExport.markdown);
    setCopied(true);
  }

  function downloadMarkdown() {
    const blob = new Blob([chatExport.markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = chatExport.filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div className="modal spec-modal" onClick={(e) => e.stopPropagation()}>
        <div className="spec-header">
          <h3>Export chat</h3>
          <span className={`readiness-badge ${chatExport.readiness.status}`}>
            {chatExport.readiness.status.replace(/_/g, " ")}
          </span>
        </div>
        <p className="muted import-lead">
          Copy this pack into ChatGPT, Claude, Gemini, or another AI to cross-validate
          the project. Then import the labeled reply back into VibePrompt.
        </p>
        <pre>{chatExport.markdown}</pre>
        <div className="modal-actions">
          <button className="btn btn-ghost" type="button" onClick={() => void copyMarkdown()}>
            {copied ? "Copied" : "Copy for another AI"}
          </button>
          <button className="btn btn-ghost" type="button" onClick={downloadMarkdown}>
            Download markdown
          </button>
          <button className="btn" type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export function SpecModal({ spec, onClose }: SpecProps) {
  useEscapeKey(onClose);
  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div className="modal spec-modal" onClick={(e) => e.stopPropagation()}>
        <div className="spec-header">
          <h3>Specification</h3>
          <span className={`readiness-badge ${spec.readiness.status}`}>
            {spec.readiness.status.replace(/_/g, " ")}
          </span>
        </div>
        <pre>{spec.markdown}</pre>
        <div className="modal-actions">
          <button
            className="btn btn-ghost"
            type="button"
            onClick={() => void navigator.clipboard.writeText(spec.markdown)}
          >
            Copy markdown
          </button>
          <button className="btn" type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
