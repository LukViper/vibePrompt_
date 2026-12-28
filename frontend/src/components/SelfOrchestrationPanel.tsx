import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useEscapeKey } from "../hooks/useEscapeKey";
import { runAutomaticOrchestration } from "../lib/selfOrchAutomatic";
import {
  handoffToSelfOrchExtension,
  openSelfOrchWorkers,
  pingSelfOrchExtension,
  type WorkerProbe,
} from "../lib/selfOrchExtension";
import type {
  ReadinessResult,
  SelfOrchHandoffMode,
  SelfOrchRun,
  SelfOrchTask,
} from "../types";

const LIVE_WORKERS = [
  { id: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com/" },
  { id: "claude", name: "Claude", url: "https://claude.ai/new" },
  { id: "gemini", name: "Gemini", url: "https://gemini.google.com/app" },
  { id: "deepseek", name: "DeepSeek", url: "https://chat.deepseek.com/" },
];

type Props = {
  readiness: ReadinessResult | null;
  busy: boolean;
  run: SelfOrchRun | null;
  onClose: () => void;
  onStart: (force: boolean, restart?: boolean) => Promise<SelfOrchRun | void>;
  onHandoff: (taskId: string) => Promise<SelfOrchRun | void>;
  onSubmit: (taskId: string, content: string) => Promise<SelfOrchRun | void>;
  onRetry: (taskId: string) => Promise<SelfOrchRun | void>;
  onReroute: (taskId: string, workerId?: string) => Promise<SelfOrchRun | void>;
  onRateLimit: (taskId: string) => Promise<SelfOrchRun | void>;
  onPause: (taskId: string) => Promise<void>;
  onResume: (taskId: string) => Promise<void>;
  onDownload: () => Promise<void>;
};

function statusLabel(status: string): string {
  return status.replace(/_/g, " ");
}

async function requireRun(result: Promise<SelfOrchRun | void>, label: string): Promise<SelfOrchRun> {
  const run = await result;
  if (!run) throw new Error(`${label} did not return the updated run.`);
  return run;
}

export function SelfOrchestrationPanel({
  readiness,
  busy,
  run,
  onClose,
  onStart,
  onHandoff,
  onSubmit,
  onRetry,
  onReroute,
  onRateLimit,
  onPause,
  onResume,
  onDownload,
}: Props) {
  const [force, setForce] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useState<SelfOrchHandoffMode>("assisted");
  const [extensionReady, setExtensionReady] = useState(false);
  const [handoffNote, setHandoffNote] = useState<string | null>(null);
  const [probes, setProbes] = useState<WorkerProbe[]>([]);
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const [autoPhase, setAutoPhase] = useState<"idle" | "opening" | "confirm" | "running" | "done">(
    "idle"
  );
  const stopRef = useRef(false);
  useEscapeKey(onClose);

  const implReady = readiness?.implementation_ready === true;
  const blocked = Boolean(run?.blocked) || (!implReady && !force && !run);
  const tasks = run?.tasks ?? [];
  const selected: SelfOrchTask | undefined = useMemo(() => {
    if (!tasks.length) return undefined;
    return tasks.find((t) => t.id === selectedId) ?? tasks.find((t) => t.status === "ready") ?? tasks[0];
  }, [tasks, selectedId]);

  useEffect(() => {
    void pingSelfOrchExtension().then(setExtensionReady);
  }, [mode, run?.id]);

  useEffect(() => {
    if (selected?.result_text) setDraft(selected.result_text);
    else setDraft("");
  }, [selected?.id, selected?.result_text]);

  async function copyPrompt() {
    if (!selected) return;
    await navigator.clipboard.writeText(selected.prompt);
    setHandoffNote("Prompt copied. Paste it into the assigned worker.");
  }

  async function handleHandoff() {
    if (!selected) return;
    await onHandoff(selected.id);
    const useExtension = extensionReady && mode !== "manual";
    if (!useExtension) {
      window.open(selected.worker_url, "_blank", "noopener,noreferrer");
      await navigator.clipboard.writeText(selected.prompt);
      setHandoffNote(
        `Opened ${selected.worker_name}. Prompt copied — paste it, click Send, then paste the result back here.`
      );
      return;
    }
    const ack = await handoffToSelfOrchExtension({
      workerUrl: selected.worker_url,
      prompt: selected.prompt,
      mode,
      workerId: selected.worker_id,
      taskId: selected.id,
    });
    if (!ack.ok) {
      await navigator.clipboard.writeText(selected.prompt);
      setHandoffNote(
        ack.error ||
          "Extension could not fill the composer. Prompt copied for manual paste."
      );
      return;
    }
    setHandoffNote(
      mode === "automatic"
        ? `Extension filled ${selected.worker_name} and clicked Send. Paste the result back when it finishes.`
        : `Extension put the prompt in the ${selected.worker_name} composer. Adapt it there if you want, click Send, then paste the result back here.`
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selected || !draft.trim()) return;
    await onSubmit(selected.id, draft.trim());
  }

  async function openWorkersForAutomatic() {
    if (!extensionReady) {
      setHandoffNote(
        "Automatic mode needs the VibePrompt extension from /home/luk_viper/project/extension. Reload that extension, then refresh this page."
      );
      return;
    }
    setAutoPhase("opening");
    setHandoffNote("Opening ChatGPT, Claude, Gemini, and DeepSeek.");
    const opened = await openSelfOrchWorkers(LIVE_WORKERS);
    const nextProbes = opened.workers.length
      ? opened.workers
      : LIVE_WORKERS.map((worker) => ({
          id: worker.id,
          url: worker.url,
          ok: false,
          loggedIn: false,
          composerFound: false,
          rateLimited: false,
          captcha: false,
          error: opened.error,
        }));
    setProbes(nextProbes);
    const nextConfirmed: Record<string, boolean> = {};
    for (const probe of nextProbes) {
      nextConfirmed[probe.id] = Boolean(probe.loggedIn && !probe.rateLimited && !probe.captcha);
    }
    setConfirmed(nextConfirmed);
    setAutoPhase("confirm");
    setHandoffNote(
      opened.ok
        ? "Confirm that every checked worker is signed in and still has rate limit left."
        : opened.error || "Some worker tabs could not be checked. Confirm only the ones that are ready."
    );
  }

  async function startAutomatic() {
    if (!run) return;
    const confirmedIds = LIVE_WORKERS.filter((worker) => confirmed[worker.id]).map((worker) => worker.id);
    if (!confirmedIds.length) {
      setHandoffNote("Confirm at least one worker that is signed in and has quota left.");
      return;
    }
    stopRef.current = false;
    setAutoPhase("running");
    try {
      const finished = await runAutomaticOrchestration({
        run,
        confirmedWorkerIds: confirmedIds,
        api: {
          handoff: (taskId) => requireRun(onHandoff(taskId), "Handoff"),
          submit: (taskId, content) => requireRun(onSubmit(taskId, content), "Submit"),
          retry: (taskId) => requireRun(onRetry(taskId), "Retry"),
          reroute: (taskId, workerId) => requireRun(onReroute(taskId, workerId), "Reroute"),
          rateLimit: (taskId) => requireRun(onRateLimit(taskId), "Rate limit"),
        },
        onProgress: ({ run: next, note }) => {
          setHandoffNote(note);
          if (next.tasks[0]) setSelectedId(next.tasks.find((task) => task.status !== "completed")?.id ?? next.tasks[0].id);
        },
        shouldStop: () => stopRef.current,
      });
      if (finished.status === "completed") {
        await onDownload();
        setAutoPhase("done");
        setHandoffNote("Project complete. The ZIP download has started.");
      } else {
        setAutoPhase("confirm");
        setHandoffNote("Automatic run stopped before every task finished.");
      }
    } catch (err) {
      setAutoPhase("confirm");
      setHandoffNote(String(err));
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal spec-modal self-orch-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-labelledby="self-orch-title"
      >
        <div className="spec-header agent-prompt-header">
          <h3 id="self-orch-title">Self-Orchestration</h3>
          {readiness && (
            <span className={`readiness-badge ${readiness.status}`}>
              {implReady ? "implementation ready" : readiness.status.replace(/_/g, " ")}
            </span>
          )}
          <button
            className="self-orch-close"
            type="button"
            aria-label="Close"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="self-orch-scroll">
          <p className="muted">
            VibePrompt splits the approved spec, routes each task to a worker AI, and
            packages the finished source as a ZIP. Automatic mode opens every worker first,
            then runs the handoffs after you confirm login and quota.
          </p>

          {!run && (
            <div className="self-orch-start">
              {!implReady && (
                <div className="banner warn">
                  Readiness Gate incomplete. Resolve blockers, or enable force after review.
                </div>
              )}
              {!implReady && (
                <label className="force-row">
                  <input
                    type="checkbox"
                    checked={force}
                    onChange={(e) => setForce(e.target.checked)}
                  />
                  Force start after review
                </label>
              )}
              <button
                className="btn"
                type="button"
                disabled={busy || blocked}
                onClick={() => void onStart(force)}
              >
                {busy ? "Planning…" : "Start Self-Orchestration"}
              </button>
            </div>
          )}

          {run?.blocked && (
            <div className="banner warn">{run.block_reasons.join(" · ")}</div>
          )}

          {run && !run.blocked && (
            <>
              <div className="self-orch-toolbar">
                <p className="muted">
                  Run {run.status} · {tasks.filter((t) => t.status === "completed").length}/
                  {tasks.length} tasks complete
                  {extensionReady ? " · extension detected" : " · VibePrompt extension not detected"}
                </p>
                <div className="self-orch-modes">
                  {(["manual", "assisted", "automatic"] as SelfOrchHandoffMode[]).map(
                    (value) => (
                      <label key={value}>
                        <input
                          type="radio"
                          name="self-orch-mode"
                          checked={mode === value}
                          onChange={() => {
                            setMode(value);
                            if (value !== "automatic") setAutoPhase("idle");
                          }}
                        />
                        {value}
                      </label>
                    )
                  )}
                </div>
                <button
                  className="btn btn-ghost btn-sm"
                  type="button"
                  disabled={busy || run.status !== "completed"}
                  onClick={() => void onDownload()}
                >
                  Download ZIP
                </button>
                {run.status === "completed" && (
                  <button
                    className="btn btn-sm"
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setAutoPhase("idle");
                      setSelectedId(null);
                      setHandoffNote(null);
                      void onStart(false, true);
                    }}
                  >
                    Start new run
                  </button>
                )}
              </div>

              {mode === "automatic" && (
                <div className="self-orch-auto">
                  {!extensionReady && (
                    <p className="hint">
                      Reload the VibePrompt extension from /home/luk_viper/project/extension, then refresh this page.
                    </p>
                  )}
                  {autoPhase === "idle" && (
                    <button
                      className="btn"
                      type="button"
                      disabled={busy || run.status === "completed"}
                      onClick={() => void openWorkersForAutomatic()}
                    >
                      Open all workers
                    </button>
                  )}
                  {autoPhase === "opening" && <p className="hint">Opening every worker tab…</p>}
                  {(autoPhase === "confirm" || autoPhase === "running" || autoPhase === "done") && (
                    <div className="self-orch-confirm">
                      <p>Confirm each worker is signed in and still has rate limit left.</p>
                      {LIVE_WORKERS.map((worker) => {
                        const probe = probes.find((item) => item.id === worker.id);
                        return (
                          <label key={worker.id} className="self-orch-worker-check">
                            <input
                              type="checkbox"
                              checked={Boolean(confirmed[worker.id])}
                              disabled={autoPhase !== "confirm"}
                              onChange={(e) =>
                                setConfirmed((prev) => ({ ...prev, [worker.id]: e.target.checked }))
                              }
                            />
                            <span>
                              {worker.name}
                              {probe?.loggedIn ? " · signed in" : " · sign-in not detected"}
                              {probe?.rateLimited ? " · rate limited" : " · quota looks available"}
                              {probe?.captcha ? " · CAPTCHA" : ""}
                              {probe?.error ? ` · ${probe.error}` : ""}
                            </span>
                          </label>
                        );
                      })}
                      {autoPhase === "confirm" && (
                        <button className="btn" type="button" onClick={() => void startAutomatic()}>
                          Confirm and run automatically
                        </button>
                      )}
                      {autoPhase === "running" && (
                        <button
                          className="btn btn-ghost"
                          type="button"
                          onClick={() => {
                            stopRef.current = true;
                          }}
                        >
                          Stop automatic run
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="self-orch-layout">
                <ol className="self-orch-tasks">
                  {tasks.map((task) => (
                    <li key={task.id}>
                      <button
                        type="button"
                        className={`self-orch-task ${selected?.id === task.id ? "active" : ""}`}
                        onClick={() => setSelectedId(task.id)}
                      >
                        <strong>{task.title}</strong>
                        <span>
                          {task.worker_name} · {statusLabel(task.status)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>

                {selected && (
                  <section className="self-orch-detail">
                    <h4>{selected.title}</h4>
                    <p className="muted">{selected.goal}</p>
                    <p>
                      Assigned worker:{" "}
                      <a href={selected.worker_url} target="_blank" rel="noreferrer">
                        {selected.worker_name}
                      </a>
                    </p>
                    {selected.depends_on.length > 0 && (
                      <p className="muted">Depends on: {selected.depends_on.join(", ")}</p>
                    )}
                    {selected.pause_reason && (
                      <div className="banner warn">{selected.pause_reason}</div>
                    )}
                    {selected.validation && !selected.validation.passed && (
                      <div className="banner warn">
                        {selected.validation.issues.join(" · ")}
                      </div>
                    )}
                    <pre>{selected.prompt}</pre>
                    {mode !== "automatic" && (
                      <>
                        <div className="self-orch-actions">
                          <button className="btn btn-ghost" type="button" onClick={() => void copyPrompt()}>
                            Copy prompt
                          </button>
                          <button
                            className="btn"
                            type="button"
                            disabled={
                              busy ||
                              !["ready", "failed_validation", "rate_limited"].includes(selected.status)
                            }
                            onClick={() => void handleHandoff()}
                          >
                            Hand off to {selected.worker_name}
                          </button>
                          <button
                            className="btn btn-ghost"
                            type="button"
                            disabled={busy || selected.status === "completed"}
                            onClick={() => void onRateLimit(selected.id)}
                          >
                            Rate limited
                          </button>
                          <button
                            className="btn btn-ghost"
                            type="button"
                            disabled={busy || selected.status === "completed"}
                            onClick={() => void onReroute(selected.id)}
                          >
                            Reroute
                          </button>
                          <button
                            className="btn btn-ghost"
                            type="button"
                            disabled={busy || selected.status === "completed"}
                            onClick={() =>
                              void (selected.status === "paused"
                                ? onResume(selected.id)
                                : onPause(selected.id))
                            }
                          >
                            {selected.status === "paused" ? "Resume" : "Pause"}
                          </button>
                          {selected.status === "failed_validation" && (
                            <button
                              className="btn btn-ghost"
                              type="button"
                              disabled={busy}
                              onClick={() => void onRetry(selected.id)}
                            >
                              Retry
                            </button>
                          )}
                        </div>
                        <form onSubmit={(e) => void handleSubmit(e)}>
                          <label htmlFor="self-orch-result">Paste worker result</label>
                          <textarea
                            id="self-orch-result"
                            rows={8}
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            placeholder="Paste the worker AI response here"
                          />
                          <button
                            className="btn"
                            type="submit"
                            disabled={busy || !draft.trim() || selected.status === "blocked"}
                          >
                            Validate and save result
                          </button>
                        </form>
                      </>
                    )}
                    {handoffNote && <p className="hint">{handoffNote}</p>}
                  </section>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
