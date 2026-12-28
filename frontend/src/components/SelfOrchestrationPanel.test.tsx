import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SelfOrchestrationPanel } from "./SelfOrchestrationPanel";
import type { ReadinessResult, SelfOrchRun } from "../types";

const notReady: ReadinessResult = {
  ready: false,
  status: "not_ready",
  blockers: ["checklist incomplete"],
  warnings: [],
  missing_essentials: [],
  accepted_risk_summaries: [],
  unblock_actions: [],
  score_pct: 40,
  implementation_ready: false,
};

const ready: ReadinessResult = {
  ...notReady,
  ready: true,
  status: "ready",
  blockers: [],
  score_pct: 100,
  implementation_ready: true,
};

const run: SelfOrchRun = {
  id: "sor_1",
  project_id: "prj_1",
  status: "running",
  force: false,
  planner: "deterministic",
  spec_markdown: "# Spec",
  blocked: false,
  block_reasons: [],
  readiness: ready,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  artifacts: [],
  tasks: [
    {
      id: "sot_1",
      key: "research",
      title: "Collect research and constraints",
      goal: "Gather facts",
      capability: "research",
      output_kind: "research",
      depends_on: [],
      acceptance: ["Lists sources"],
      worker_id: "gemini",
      worker_name: "Gemini",
      worker_url: "https://gemini.google.com/app",
      prompt: "Do the research task",
      status: "ready",
      result_text: null,
      validation: null,
      attempt: 1,
      pause_reason: null,
    },
  ],
};

const handlers = {
  onClose: vi.fn(),
  onStart: vi.fn(),
  onHandoff: vi.fn(async () => undefined),
  onSubmit: vi.fn(async () => undefined),
  onRetry: vi.fn(async () => undefined),
  onReroute: vi.fn(async () => undefined),
  onRateLimit: vi.fn(async () => undefined),
  onPause: vi.fn(async () => undefined),
  onResume: vi.fn(async () => undefined),
  onDownload: vi.fn(async () => undefined),
};

describe("SelfOrchestrationPanel", () => {
  it("keeps start locked until the readiness gate passes or force is enabled", async () => {
    const user = userEvent.setup();
    render(
      <SelfOrchestrationPanel
        readiness={notReady}
        busy={false}
        run={null}
        {...handlers}
      />
    );
    expect(screen.getByRole("button", { name: /Start Self-Orchestration/i })).toBeDisabled();
    await user.click(screen.getByLabelText(/Force start after review/i));
    expect(screen.getByRole("button", { name: /Start Self-Orchestration/i })).toBeEnabled();
  });

  it("shows a ready task and accepts a pasted worker result", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => undefined);
    render(
      <SelfOrchestrationPanel
        readiness={ready}
        busy={false}
        run={run}
        {...handlers}
        onSubmit={onSubmit}
      />
    );
    expect(screen.getAllByText(/Collect research and constraints/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Do the research task/i)).toBeInTheDocument();
    await user.type(
      screen.getByLabelText(/Paste worker result/i),
      "Research notes with sources, risks, and assumptions for the analyst workflow."
    );
    await user.click(screen.getByRole("button", { name: /Validate and save result/i }));
    expect(onSubmit).toHaveBeenCalled();
  });

  it("offers a new run after the previous one completed", async () => {
    const user = userEvent.setup();
    const onStart = vi.fn(async () => undefined);
    render(
      <SelfOrchestrationPanel
        readiness={ready}
        busy={false}
        run={{ ...run, status: "completed" }}
        {...handlers}
        onStart={onStart}
      />
    );
    await user.click(screen.getByRole("button", { name: /Start new run/i }));
    expect(onStart).toHaveBeenCalledWith(false, true);
  });

  it("asks for worker confirmation before an automatic run", async () => {
    const user = userEvent.setup();
    render(
      <SelfOrchestrationPanel
        readiness={ready}
        busy={false}
        run={run}
        {...handlers}
      />
    );
    await user.click(screen.getByLabelText(/automatic/i));
    expect(screen.getByRole("button", { name: /Open all workers/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Confirm and run automatically/i })).not.toBeInTheDocument();
  });
});
