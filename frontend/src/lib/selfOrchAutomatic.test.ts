import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SelfOrchRun, SelfOrchTask } from "../types";
import { runAutomaticOrchestration } from "./selfOrchAutomatic";

vi.mock("./selfOrchExtension", () => ({
  runSelfOrchAutomaticTask: vi.fn(),
}));

import { runSelfOrchAutomaticTask } from "./selfOrchExtension";

function task(partial: Partial<SelfOrchTask> & Pick<SelfOrchTask, "id" | "key" | "worker_id">): SelfOrchTask {
  return {
    title: partial.title ?? partial.key,
    goal: "goal",
    capability: "research",
    output_kind: "research",
    depends_on: [],
    acceptance: [],
    worker_name: partial.worker_id,
    worker_url: "https://example.com",
    prompt: "prompt",
    status: "ready",
    result_text: null,
    validation: null,
    attempt: 1,
    pause_reason: null,
    ...partial,
  };
}

function runWith(tasks: SelfOrchTask[], status = "running"): SelfOrchRun {
  return {
    id: "sor_1",
    project_id: "prj_1",
    status,
    force: false,
    planner: "deterministic",
    spec_markdown: "# Spec",
    tasks,
    artifacts: [],
    blocked: false,
    block_reasons: [],
    readiness: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
}

describe("runAutomaticOrchestration", () => {
  beforeEach(() => {
    vi.mocked(runSelfOrchAutomaticTask).mockReset();
  });

  it("reroutes after a rate limit and finishes the remaining task", async () => {
    const research = task({ id: "t1", key: "research", worker_id: "gemini" });
    let current = runWith([research]);

    vi.mocked(runSelfOrchAutomaticTask)
      .mockResolvedValueOnce({ ok: false, rateLimited: true, error: "rate limit" })
      .mockResolvedValueOnce({
        ok: true,
        text: "Research notes with sources, risks, and assumptions for the workflow.",
      });

    const api = {
      handoff: vi.fn(async () => current),
      submit: vi.fn(async (_id: string, content: string) => {
        current = runWith(
          [{ ...research, worker_id: "chatgpt", status: "completed", result_text: content }],
          "completed"
        );
        return current;
      }),
      retry: vi.fn(async () => current),
      rateLimit: vi.fn(async () => {
        current = runWith([{ ...research, status: "rate_limited" }]);
        return current;
      }),
      reroute: vi.fn(async (_id: string, workerId?: string) => {
        current = runWith([
          {
            ...research,
            worker_id: workerId || "chatgpt",
            worker_name: workerId || "chatgpt",
            status: "ready",
          },
        ]);
        return current;
      }),
    };

    const finished = await runAutomaticOrchestration({
      run: current,
      confirmedWorkerIds: ["gemini", "chatgpt"],
      api,
      onProgress: () => undefined,
    });

    expect(api.rateLimit).toHaveBeenCalled();
    expect(api.reroute).toHaveBeenCalled();
    expect(finished.status).toBe("completed");
    expect(api.submit).toHaveBeenCalled();
  });

  it("resumes a task that is already waiting for a result", async () => {
    const research = task({
      id: "t1",
      key: "research",
      worker_id: "gemini",
      status: "waiting_for_result",
    });
    let current = runWith([research]);

    vi.mocked(runSelfOrchAutomaticTask).mockResolvedValueOnce({
      ok: true,
      text: "Research notes with sources, risks, and assumptions for the workflow.",
    });

    const api = {
      handoff: vi.fn(async () => current),
      submit: vi.fn(async (_id: string, content: string) => {
        current = runWith(
          [{ ...research, status: "completed", result_text: content }],
          "completed"
        );
        return current;
      }),
      retry: vi.fn(async () => current),
      rateLimit: vi.fn(async () => current),
      reroute: vi.fn(async () => current),
    };

    const finished = await runAutomaticOrchestration({
      run: current,
      confirmedWorkerIds: ["gemini"],
      api,
      onProgress: () => undefined,
    });

    expect(api.handoff).not.toHaveBeenCalled();
    expect(api.submit).toHaveBeenCalled();
    expect(finished.status).toBe("completed");
  });

  it("reroutes an unconfirmed worker straight to a confirmed worker", async () => {
    const architecture = task({
      id: "t2",
      key: "architecture",
      title: "Draft architecture and module plan",
      worker_id: "claude",
      capability: "critique",
    });
    let current = runWith([architecture]);

    vi.mocked(runSelfOrchAutomaticTask).mockResolvedValueOnce({
      ok: true,
      text: "Architecture notes with modules, data flow, and assumptions for the workflow.",
    });

    const api = {
      handoff: vi.fn(async () => current),
      submit: vi.fn(async (_id: string, content: string) => {
        current = runWith(
          [{ ...architecture, worker_id: "gemini", status: "completed", result_text: content }],
          "completed"
        );
        return current;
      }),
      retry: vi.fn(async () => current),
      rateLimit: vi.fn(async () => current),
      reroute: vi.fn(async (_id: string, workerId?: string) => {
        current = runWith([
          {
            ...architecture,
            worker_id: workerId || "gemini",
            worker_name: "Gemini",
            status: "ready",
          },
        ]);
        return current;
      }),
    };

    const finished = await runAutomaticOrchestration({
      run: current,
      confirmedWorkerIds: ["gemini"],
      api,
      onProgress: () => undefined,
    });

    expect(api.reroute).toHaveBeenCalledWith("t2", "gemini");
    expect(api.submit).toHaveBeenCalled();
    expect(finished.status).toBe("completed");
  });
});
