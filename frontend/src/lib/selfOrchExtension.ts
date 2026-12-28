import type { SelfOrchHandoffMode } from "../types";

const PAGE_SOURCE = "vibeprompt";
const EXT_SOURCE = "vibeprompt-extension";

export type ExtensionHandoff = {
  workerUrl: string;
  prompt: string;
  mode: SelfOrchHandoffMode;
  workerId: string;
  taskId: string;
};

export type WorkerTarget = {
  id: string;
  name: string;
  url: string;
};

export type WorkerProbe = {
  id: string;
  url: string;
  ok: boolean;
  loggedIn: boolean;
  composerFound: boolean;
  rateLimited: boolean;
  captcha: boolean;
  error?: string;
};

export type AutomaticRunResult = {
  ok: boolean;
  text?: string;
  rateLimited?: boolean;
  captcha?: boolean;
  loggedIn?: boolean;
  error?: string;
};

function post(type: string, payload?: unknown) {
  window.postMessage({ source: PAGE_SOURCE, type, payload }, window.location.origin);
}

function waitFor<T>(ackType: string, timeoutMs: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      window.removeEventListener("message", onMessage);
      resolve(fallback);
    }, timeoutMs);

    function onMessage(event: MessageEvent) {
      if (event.source !== window) return;
      const data = event.data as { source?: string; type?: string; payload?: T } | null;
      if (data?.source === EXT_SOURCE && data.type === ackType) {
        window.clearTimeout(timer);
        window.removeEventListener("message", onMessage);
        resolve((data.payload ?? fallback) as T);
      }
    }

    window.addEventListener("message", onMessage);
  });
}

export function pingSelfOrchExtension(timeoutMs = 1500): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      window.removeEventListener("message", onMessage);
      resolve(false);
    }, timeoutMs);

    function onMessage(event: MessageEvent) {
      if (event.source !== window) return;
      const data = event.data as { source?: string; type?: string } | null;
      if (data?.source === EXT_SOURCE && data.type === "VIBEPROMPT_SELF_ORCH_PONG") {
        window.clearTimeout(timer);
        window.removeEventListener("message", onMessage);
        resolve(true);
      }
    }

    window.addEventListener("message", onMessage);
    post("VIBEPROMPT_SELF_ORCH_PING");
  });
}

export function handoffToSelfOrchExtension(
  payload: ExtensionHandoff,
  timeoutMs = 20000
): Promise<{ ok: boolean; error?: string }> {
  const pending = waitFor("VIBEPROMPT_SELF_ORCH_ACK", timeoutMs, {
    ok: false,
    error: "Extension did not acknowledge the handoff.",
  });
  post("VIBEPROMPT_SELF_ORCH_HANDOFF", payload);
  return pending;
}

export async function openSelfOrchWorkers(
  workers: WorkerTarget[],
  timeoutMs = 45000
): Promise<{ ok: boolean; workers: WorkerProbe[]; error?: string }> {
  const pending = waitFor<{ ok: boolean; workers?: WorkerProbe[]; error?: string }>(
    "VIBEPROMPT_SELF_ORCH_WORKERS_ACK",
    timeoutMs,
    { ok: false, workers: [], error: "Extension did not open the worker tabs." }
  );
  post("VIBEPROMPT_SELF_ORCH_OPEN_WORKERS", { workers });
  const result = await pending;
  return { ok: Boolean(result.ok), workers: result.workers ?? [], error: result.error };
}

export function runSelfOrchAutomaticTask(
  payload: { workerId: string; workerUrl: string; prompt: string; taskId: string },
  timeoutMs = 270000
): Promise<AutomaticRunResult> {
  const pending = waitFor<AutomaticRunResult>("VIBEPROMPT_SELF_ORCH_RUN_ACK", timeoutMs, {
    ok: false,
    error: "Extension did not return the worker response.",
  });
  post("VIBEPROMPT_SELF_ORCH_RUN", payload);
  return pending;
}
