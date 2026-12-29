import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ChatExportModal, ImportProjectModal } from "./Modals";
import { Sidebar } from "./Sidebar";

const project = {
  id: "p1",
  name: "WinLog",
  objective: "Help IR",
  open_finding_count: 0,
  message_count: 2,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

describe("project import rename delete UI", () => {
  it("exposes import, rename, and delete actions", async () => {
    const user = userEvent.setup();
    const onImportProject = vi.fn();
    const onRenameProject = vi.fn();
    const onDeleteProject = vi.fn();
    render(
      <Sidebar
        projects={[project]}
        activeId="p1"
        user={null}
        freeTier={null}
        fundingSource={null}
        projectQuery=""
        needsAuth={false}
        needsByok={false}
        skillsActive={0}
        skillsTotal={6}
        onQueryChange={vi.fn()}
        onSelectProject={vi.fn()}
        onNewProject={vi.fn()}
        onImportProject={onImportProject}
        onRenameProject={onRenameProject}
        onDeleteProject={onDeleteProject}
        onOpenByok={vi.fn()}
        onLogin={vi.fn()}
        onRegister={vi.fn()}
        onLogout={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: /Import AI chat/i }));
    expect(onImportProject).toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /Rename WinLog/i }));
    expect(onRenameProject).toHaveBeenCalledWith(project);
    await user.click(screen.getByRole("button", { name: /Delete WinLog/i }));
    expect(onDeleteProject).toHaveBeenCalledWith(project);
  });

  it("submits a pasted transcript from the import modal", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<ImportProjectModal busy={false} onClose={vi.fn()} onSubmit={onSubmit} />);
    await user.type(
      screen.getByLabelText(/Chat transcript/i),
      "Objective: Help IR analysts investigate logs"
    );
    await user.click(screen.getByRole("button", { name: /Import project/i }));
    expect(onSubmit).toHaveBeenCalledWith({
      transcript: "Objective: Help IR analysts investigate logs",
      name: undefined,
      source: "chatgpt",
    });
  });

  it("shows the chat export pack for another AI", () => {
    render(
      <ChatExportModal
        chatExport={{
          markdown: "# VibePrompt chat export: WinLog\n\nYou said:\nHelp IR analysts",
          filename: "WinLog_chat_export.md",
          readiness: {
            ready: true,
            status: "ready",
            blockers: [],
            warnings: [],
            missing_essentials: [],
            accepted_risk_summaries: [],
            unblock_actions: [],
            score_pct: 100,
            implementation_ready: true,
          },
        }}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByRole("heading", { name: /Export chat/i })).toBeInTheDocument();
    expect(screen.getByText(/Help IR analysts/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Copy for another AI/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Download markdown/i })).toBeInTheDocument();
  });
});
