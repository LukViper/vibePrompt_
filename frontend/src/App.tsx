import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "./api/client";
import { useAuth } from "./auth/AuthContext";
import { Composer } from "./components/Composer";
import { ContextPanel } from "./components/ContextPanel";
import { MessageBubble } from "./components/MessageBubble";
import { AgentPromptModal } from "./components/AgentPromptModal";
import { SelfOrchestrationPanel } from "./components/SelfOrchestrationPanel";
import {
  ByokModal,
  CreateProjectModal,
  DeleteProjectModal,
  ChatExportModal,
  ImportProjectModal,
  RenameProjectModal,
  SpecModal,
} from "./components/Modals";
import { KnowledgeLibrary } from "./components/KnowledgeLibrary";
import { MobileTabBar, type MobileTab } from "./components/MobileTabBar";
import { BrandLogo } from "./components/BrandLogo";
import { SetupWalkthrough } from "./components/SetupWalkthrough";
import { Sidebar } from "./components/Sidebar";
import { Welcome } from "./components/Welcome";
import { useByok } from "./hooks/useByok";
import { useMediaQuery } from "./hooks/useMediaQuery";
import { applyNativeChrome } from "./native/bootstrap";
import { useAndroidBack } from "./native/useAndroidBack";
import { followUpsFrom, useChat } from "./hooks/useChat";
import type { SelfOrchRun } from "./types";
import { useFreeTier } from "./hooks/useFreeTier";
import { useProjects } from "./hooks/useProjects";
import { useSetupWalkthrough } from "./hooks/useSetupWalkthrough";

type ThemeMode = "dark" | "light";

function readTheme(): ThemeMode {
  const stored = localStorage.getItem("vibeprompt_theme");
  if (stored === "light" || stored === "dark") return stored;
  return "dark";
}

function App() {
  const navigate = useNavigate();
  const { profile: user, logout: authLogout, loading: authLoading } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showKnowledge, setShowKnowledge] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNav, setMobileNav] = useState<"none" | "left" | "right">("none");
  const [theme, setTheme] = useState<ThemeMode>(readTheme);
  const [listReady, setListReady] = useState(false);
  const phone = useMediaQuery("(max-width: 860px)");
  const [showSelfOrch, setShowSelfOrch] = useState(false);
  const [selfOrchRun, setSelfOrchRun] = useState<SelfOrchRun | null>(null);

  const {
    freeTier,
    setFreeTier,
    refreshFreeTier,
    freeTierEnabled,
    needsByok,
    modePillLabel,
    modePillClass,
  } = useFreeTier();

  const byok = useByok({ refreshFreeTier, setBusy, setError });

  const projectsApi = useProjects({
    refreshFreeTier,
    setBusy,
    setError,
    setMobileNav,
  });

  const chat = useChat({
    project: projectsApi.project,
    setProject: projectsApi.setProject,
    setReadiness: projectsApi.setReadiness,
    setLimitations: projectsApi.setLimitations,
    setProviderStatus: projectsApi.setProviderStatus,
    setFundingSource: projectsApi.setFundingSource,
    setOfflineReview: projectsApi.setOfflineReview,
    setFreeTier,
    refreshFreeTier,
    refreshList: projectsApi.refreshList,
    loadProject: projectsApi.loadProject,
    setShowByok: byok.setShowByok,
    busy,
    setBusy,
    setError,
  });

  const needsAuth = freeTierEnabled && !user;
  const followUps = followUpsFrom(projectsApi.readiness, projectsApi.project);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("vibeprompt_theme", theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    meta?.setAttribute("content", theme === "dark" ? "#0b1615" : "#fafafa");
    void applyNativeChrome(theme);
  }, [theme]);

  useEffect(() => {
    if (authLoading) return;
    setListReady(false);
    const boot = async () => {
      await refreshFreeTier();
      await projectsApi.refreshSkills(Boolean(user));
      try {
        await projectsApi.refreshList();
      } catch (e) {
        setError(String(e));
      } finally {
        setListReady(true);
      }
    };
    void boot();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- boot on auth identity change
  }, [authLoading, user?.id]);

  const setup = useSetupWalkthrough({
    userId: user?.id,
    authLoading,
    projectCount: projectsApi.projects.length,
    hasOpenProject: Boolean(projectsApi.project),
    listReady,
  });

  // Returning users: open the most recent project so sign-in lands in the workbench.
  useEffect(() => {
    if (!listReady || !user || projectsApi.project) return;
    if (setup.phase !== "done") return;
    const first = projectsApi.projects[0];
    if (first) void projectsApi.loadProject(first.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once when list settles
  }, [listReady, user?.id, setup.phase, projectsApi.projects, projectsApi.project]);

  useAndroidBack(() => {
    if (showKnowledge) {
      setShowKnowledge(false);
      return true;
    }
    if (byok.showByok) {
      byok.setShowByok(false);
      return true;
    }
    if (setup.phase === "intro") {
      setup.complete();
      return true;
    }
    if (setup.phase === "workbench") {
      setup.dismissWorkbench();
      return true;
    }
    if (projectsApi.showCreate) {
      projectsApi.setShowCreate(false);
      return true;
    }
    if (projectsApi.showImport) {
      projectsApi.setShowImport(false);
      return true;
    }
    if (projectsApi.renameTarget) {
      projectsApi.setRenameTarget(null);
      return true;
    }
    if (projectsApi.deleteTarget) {
      projectsApi.setDeleteTarget(null);
      return true;
    }
    if (chat.spec) {
      chat.setSpec(null);
      return true;
    }
    if (chat.chatExport) {
      chat.setChatExport(null);
      return true;
    }
    if (chat.showAgentPrompt) {
      chat.setShowAgentPrompt(false);
      chat.setAgentPromptResult(null);
      return true;
    }
    if (mobileNav !== "none") {
      setMobileNav("none");
      return true;
    }
    return false;
  });

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "k") return;
      e.preventDefault();
      if (!projectsApi.project) {
        projectsApi.setShowCreate(true);
        return;
      }
      document
        .querySelector<HTMLTextAreaElement>(".composer-box textarea")
        ?.focus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [projectsApi.project, projectsApi.setShowCreate]);

  async function logout() {
    projectsApi.clearProjects();
    await authLogout();
    void refreshFreeTier();
    navigate("/login");
  }

  const project = projectsApi.project;

  useEffect(() => {
    if (!showSelfOrch || !project) return;
    let cancelled = false;
    void api
      .getSelfOrchestration(project.id)
      .then((run) => {
        if (!cancelled) setSelfOrchRun(run);
      })
      .catch(() => {
        if (!cancelled) setSelfOrchRun(null);
      });
    return () => {
      cancelled = true;
    };
  }, [showSelfOrch, project?.id]);

  const phoneTab: MobileTab =
    mobileNav === "left" ? "projects" : mobileNav === "right" ? "review" : "chat";

  function selectPhoneTab(tab: MobileTab) {
    if (tab === "chat") {
      setMobileNav("none");
      return;
    }
    if (tab === "review" && !project) return;
    setMobileNav((current) =>
      current === (tab === "projects" ? "left" : "right")
        ? "none"
        : tab === "projects"
          ? "left"
          : "right",
    );
  }

  return (
    <div
      className={`app ${sidebarCollapsed ? "sidebar-is-collapsed" : ""} ${
        panelOpen && project ? "panel-open" : "panel-closed"
      }`}
    >
      {projectsApi.offlineReview && (
        <div className="offline-banner" role="status">
          Offline heuristic mode — not live adversarial review.
        </div>
      )}

      <header className="top-bar">
        <div className="top-bar-crumb">
          <span className="brand-mark-sm" aria-hidden="true">
            <BrandLogo variant="mark" alt="" />
          </span>
          <span className="sep">/</span>
          <span className="title">{project?.name ?? "VibePrompt"}</span>
          {project?.behavioural_mode && (
            <>
              <span className="sep">·</span>
              <span
                className="mono"
                style={{ color: "var(--ink-faint)", fontSize: "0.6875rem" }}
              >
                {(project.behavioural_mode === "grill_review"
                  ? "review"
                  : project.behavioural_mode
                ).toUpperCase()}
              </span>
            </>
          )}
        </div>
        <div className="top-bar-actions">
          <button
            type="button"
            className={modePillClass}
            onClick={() => byok.setShowByok(true)}
            title="Bring your own API key / inference settings"
          >
            {modePillLabel}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
            title="Toggle theme"
          >
            {theme === "dark" ? "Light" : "Dark"}
          </button>
          {project && (
            <>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void chat.exportChat()}
                disabled={busy}
              >
                Export chat
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void chat.exportSpec()}
                disabled={busy}
              >
                Spec
              </button>
            </>
          )}
        </div>
      </header>

      {(mobileNav === "left" || mobileNav === "right") && (
        <button
          type="button"
          className="drawer-scrim"
          aria-label="Close drawer"
          onClick={() => setMobileNav("none")}
        />
      )}

      <div className={`sidebar-shell ${mobileNav === "left" ? "drawer-open" : ""}`}>
        <Sidebar
          projects={projectsApi.projects}
          activeId={project?.id ?? null}
          activeMode={project?.behavioural_mode}
          user={user}
          freeTier={freeTier}
          fundingSource={projectsApi.fundingSource}
          projectQuery={projectsApi.projectQuery}
          needsAuth={needsAuth}
          needsByok={needsByok}
          skillsActive={projectsApi.skillsActive}
          skillsTotal={projectsApi.skillsTotal}
          onQueryChange={projectsApi.setProjectQuery}
          onSelectProject={(id) => void projectsApi.loadProject(id)}
          onNewProject={() => projectsApi.setShowCreate(true)}
          onImportProject={() => projectsApi.setShowImport(true)}
          onRenameProject={(item) => projectsApi.setRenameTarget(item)}
          onDeleteProject={(item) => projectsApi.setDeleteTarget(item)}
          onOpenByok={() => byok.setShowByok(true)}
          onLogin={() => navigate("/login")}
          onRegister={() => navigate("/signup")}
          onLogout={() => void logout()}
          onOpenKnowledge={() => setShowKnowledge(true)}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        />
      </div>

      <main className="main">
        <div className="mobile-bar">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setMobileNav("left")}
          >
            Projects
          </button>
          <span className="mobile-title">{project?.name ?? "VibePrompt"}</span>
          {project && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setMobileNav("right")}
            >
              State
            </button>
          )}
        </div>

        {needsAuth || !project ? (
          <Welcome
            allocated={freeTier?.allocated ?? 20}
            needsAuth={needsAuth}
            setupMode={setup.phase === "brief"}
            onStart={(brief) => void projectsApi.createFromBrief(brief)}
            onRegister={() => navigate("/signup")}
            onPickExample={projectsApi.openCreateWithExample}
            onImport={() => projectsApi.setShowImport(true)}
          />
        ) : (
          <>
            <header className="main-header">
              <div>
                <h2>{project.name}</h2>
                <div className="project-title-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() =>
                      projectsApi.setRenameTarget({
                        id: project.id,
                        name: project.name,
                        objective: project.objective,
                        open_finding_count: 0,
                        message_count: project.messages.length,
                        created_at: project.created_at,
                        updated_at: project.updated_at,
                      })
                    }
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() =>
                      projectsApi.setDeleteTarget({
                        id: project.id,
                        name: project.name,
                        objective: project.objective,
                        open_finding_count: 0,
                        message_count: project.messages.length,
                        created_at: project.created_at,
                        updated_at: project.updated_at,
                      })
                    }
                  >
                    Delete
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => void chat.exportChat()}
                    disabled={busy}
                  >
                    Export chat
                  </button>
                </div>
                <p className="muted header-sub">
                  {project.objective ||
                    "No objective yet — assert the problem and stack."}
                </p>
              </div>
              <div className="header-actions">
                <button
                  className="btn btn-ghost btn-sm"
                  type="button"
                  onClick={() => {
                    if (window.matchMedia("(max-width: 1100px)").matches) {
                      setMobileNav("right");
                    } else {
                      setPanelOpen((v) => !v);
                    }
                  }}
                >
                  {panelOpen ? "Hide inspector" : "Show inspector"}
                </button>
                <button
                  className={
                    projectsApi.readiness?.implementation_ready
                      ? "btn btn-sm"
                      : "btn btn-ghost btn-sm"
                  }
                  type="button"
                  onClick={() => chat.openAgentPrompt()}
                  disabled={busy}
                  title={
                    projectsApi.readiness?.implementation_ready
                      ? "Export Agent Spec"
                      : "Locked until Readiness Gate passes"
                  }
                >
                  Export Agent Spec
                </button>
                <button
                  className={
                    projectsApi.readiness?.implementation_ready
                      ? "btn btn-sm"
                      : "btn btn-ghost btn-sm"
                  }
                  type="button"
                  onClick={() => {
                    setSelfOrchRun(null);
                    setShowSelfOrch(true);
                  }}
                  disabled={busy}
                  title={
                    projectsApi.readiness?.implementation_ready
                      ? "Self-Orchestration"
                      : "Locked until Readiness Gate passes"
                  }
                >
                  Self-Orchestrate
                </button>
              </div>
            </header>

            {projectsApi.providerStatus && (
              <div
                className="provider-status"
                title={projectsApi.providerStatus}
              >
                {projectsApi.providerStatus}
                {projectsApi.fundingSource
                  ? ` · Funding: ${projectsApi.fundingSource}`
                  : ""}
              </div>
            )}
            {projectsApi.limitations.length > 0 && (
              <div className="banner warn">
                {projectsApi.limitations.join(" · ")}
              </div>
            )}
            {error && <div className="banner danger">{error}</div>}
            {needsByok && (
              <div className="banner warn">
                Free generations exhausted.{" "}
                <button
                  className="btn btn-sm"
                  type="button"
                  onClick={() => byok.setShowByok(true)}
                >
                  Configure BYOK
                </button>
              </div>
            )}
            {setup.phase === "workbench" && (
              <SetupWalkthrough
                phase="workbench"
                allocated={freeTier?.allocated ?? 20}
                hasMessages={(project?.messages.length ?? 0) > 0}
                onStartBrief={setup.startBrief}
                onSkip={setup.complete}
                onDismissTip={setup.dismissWorkbench}
              />
            )}

            <div className="chat" aria-label="Conversation">
              {project.messages.length === 0 && !busy ? (
                <div className="chat-empty">
                  <p className="chat-empty-title">Conversation</p>
                  <p className="muted">
                    Mentor briefs and your replies appear here. Start below —
                    state the product problem, constraints, and stack.
                  </p>
                  <ul className="chat-empty-hints">
                    <li>What problem are you solving, and for whom?</li>
                    <li>Which stack or architecture are you committing to?</li>
                    <li>What evidence supports that choice?</li>
                  </ul>
                </div>
              ) : null}
              {project.messages.map((m) => (
                <MessageBubble
                  key={m.id}
                  message={m}
                  techStack={project.tech_stack}
                  rejectedApproaches={project.rejected_approaches ?? []}
                  onCopy={(content) =>
                    void navigator.clipboard.writeText(content)
                  }
                />
              ))}
              {busy && (
                <div className="msg msg-assistant thinking" aria-live="polite">
                  <div className="msg-meta">
                    <span className="msg-role">Mentor brief</span>
                  </div>
                  <div className="thinking-dots">
                    <span />
                    <span />
                    <span />
                  </div>
                </div>
              )}
              {!busy && followUps.length > 0 && project.messages.length > 0 && (
                <div className="follow-ups">
                  {followUps.map((tip) => (
                    <button
                      key={tip}
                      type="button"
                      className="follow-chip"
                      disabled={needsByok}
                      onClick={() => chat.setDraft(tip)}
                    >
                      {tip}
                    </button>
                  ))}
                </div>
              )}
              <div ref={chat.chatEnd} />
            </div>

            <Composer
              draft={chat.draft}
              busy={busy}
              disabled={needsByok}
              onDraftChange={chat.setDraft}
              onSubmit={(e) => void chat.sendMessage(e)}
            />
          </>
        )}
        {phone && (
          <MobileTabBar
            active={phoneTab}
            reviewEnabled={Boolean(project)}
            onSelect={selectPhoneTab}
          />
        )}
      </main>

      {project && (
        <div
          className={`context-shell ${panelOpen ? "visible" : ""} ${
            mobileNav === "right" ? "drawer-open" : ""
          }`}
          aria-hidden={!panelOpen && mobileNav !== "right"}
          hidden={!panelOpen && mobileNav !== "right"}
        >
          <ContextPanel
            readiness={projectsApi.readiness}
            findings={chat.openFindings}
            decisions={project.decisions}
            techStack={project.tech_stack}
            rejectedApproaches={project.rejected_approaches ?? []}
            busy={busy}
            onUpdateFinding={(id, status, note) =>
              void chat.updateFinding(id, status, note)
            }
            onExportAgent={chat.openAgentPrompt}
            onSelfOrchestrate={() => {
              setSelfOrchRun(null);
              setShowSelfOrch(true);
            }}
            onClose={() => {
              setPanelOpen(false);
              setMobileNav("none");
            }}
          />
        </div>
      )}

      {projectsApi.showImport && (
        <ImportProjectModal
          busy={busy}
          onClose={() => projectsApi.setShowImport(false)}
          onSubmit={(body) => void projectsApi.handleImport(body)}
        />
      )}

      {projectsApi.renameTarget && (
        <RenameProjectModal
          currentName={projectsApi.renameTarget.name}
          busy={busy}
          onClose={() => projectsApi.setRenameTarget(null)}
          onSubmit={(name) => void projectsApi.handleRename(name)}
        />
      )}

      {projectsApi.deleteTarget && (
        <DeleteProjectModal
          projectName={projectsApi.deleteTarget.name}
          busy={busy}
          onClose={() => projectsApi.setDeleteTarget(null)}
          onConfirm={() => {
            setShowSelfOrch(false);
            setSelfOrchRun(null);
            void projectsApi.handleDelete();
          }}
        />
      )}

      {projectsApi.showCreate && (
        <CreateProjectModal
          name={projectsApi.newName}
          objective={projectsApi.newObjective}
          message={projectsApi.newMessage}
          busy={busy}
          onName={projectsApi.setNewName}
          onObjective={projectsApi.setNewObjective}
          onMessage={projectsApi.setNewMessage}
          onClose={() => projectsApi.setShowCreate(false)}
          onSubmit={(e) => void projectsApi.handleCreate(e)}
        />
      )}

      {byok.showByok && (
        <ByokModal
          provider={byok.byokProvider}
          model={byok.byokModel}
          apiKey={byok.byokKey}
          baseUrl={byok.byokBaseUrl}
          remaining={freeTier?.remaining ?? null}
          allocated={freeTier?.allocated ?? null}
          connected={Boolean(freeTier?.byok_configured)}
          busy={busy}
          onProvider={(p, model) => {
            byok.setByokProvider(p);
            byok.setByokModel(model);
          }}
          onModel={byok.setByokModel}
          onKey={byok.setByokKey}
          onBaseUrl={byok.setByokBaseUrl}
          onClose={() => byok.setShowByok(false)}
          onSubmit={(e) => void byok.handleByok(e)}
        />
      )}

      {chat.spec && (
        <SpecModal spec={chat.spec} onClose={() => chat.setSpec(null)} />
      )}

      {chat.chatExport && (
        <ChatExportModal
          chatExport={chat.chatExport}
          onClose={() => chat.setChatExport(null)}
        />
      )}

      {showSelfOrch && project && (
        <SelfOrchestrationPanel
          readiness={projectsApi.readiness}
          busy={busy}
          run={selfOrchRun}
          onClose={() => setShowSelfOrch(false)}
          onStart={async (force, restart = false) => {
            setBusy(true);
            try {
              const run = await api.startSelfOrchestration(project.id, { force, restart });
              setSelfOrchRun(run);
              return run;
            } catch (err) {
              setError(String(err));
              throw err;
            } finally {
              setBusy(false);
            }
          }}
          onHandoff={async (taskId) => {
            setBusy(true);
            try {
              const run = await api.handoffSelfOrchTask(project.id, taskId);
              setSelfOrchRun(run);
              return run;
            } catch (err) {
              setError(String(err));
              throw err;
            } finally {
              setBusy(false);
            }
          }}
          onSubmit={async (taskId, content) => {
            setBusy(true);
            try {
              const run = await api.submitSelfOrchResult(project.id, taskId, content);
              setSelfOrchRun(run);
              return run;
            } catch (err) {
              setError(String(err));
              throw err;
            } finally {
              setBusy(false);
            }
          }}
          onRetry={async (taskId) => {
            setBusy(true);
            try {
              const run = await api.retrySelfOrchTask(project.id, taskId);
              setSelfOrchRun(run);
              return run;
            } catch (err) {
              setError(String(err));
              throw err;
            } finally {
              setBusy(false);
            }
          }}
          onReroute={async (taskId, workerId) => {
            setBusy(true);
            try {
              const run = await api.rerouteSelfOrchTask(project.id, taskId, workerId);
              setSelfOrchRun(run);
              return run;
            } catch (err) {
              setError(String(err));
              throw err;
            } finally {
              setBusy(false);
            }
          }}
          onRateLimit={async (taskId) => {
            setBusy(true);
            try {
              const run = await api.rateLimitSelfOrchTask(project.id, taskId);
              setSelfOrchRun(run);
              return run;
            } catch (err) {
              setError(String(err));
              throw err;
            } finally {
              setBusy(false);
            }
          }}
          onPause={async (taskId) => {
            setBusy(true);
            try {
              setSelfOrchRun(await api.pauseSelfOrchTask(project.id, taskId));
            } catch (err) {
              setError(String(err));
            } finally {
              setBusy(false);
            }
          }}
          onResume={async (taskId) => {
            setBusy(true);
            try {
              setSelfOrchRun(await api.resumeSelfOrchTask(project.id, taskId));
            } catch (err) {
              setError(String(err));
            } finally {
              setBusy(false);
            }
          }}
          onDownload={async () => {
            try {
              const blob = await api.downloadSelfOrchZip(project.id);
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `${project.name.replace(/\s+/g, "_")}_self_orch.zip`;
              a.click();
              URL.revokeObjectURL(url);
            } catch (err) {
              setError(String(err));
            }
          }}
        />
      )}

      {chat.showAgentPrompt && project && (
        <AgentPromptModal
          readiness={projectsApi.readiness}
          busy={busy}
          result={chat.agentPromptResult}
          preview={chat.agentPromptPreview}
          onClose={() => {
            chat.setShowAgentPrompt(false);
            chat.setAgentPromptResult(null);
          }}
          onPreview={(opts) => void chat.previewAgentSkills(opts)}
          onGenerate={(opts) => void chat.generateAgentPrompt(opts)}
        />
      )}

      {showKnowledge && user && (
        <KnowledgeLibrary
          onClose={() => setShowKnowledge(false)}
          onError={(msg) => setError(msg)}
        />
      )}

      {setup.phase === "intro" && (
        <SetupWalkthrough
          phase="intro"
          allocated={freeTier?.allocated ?? 20}
          onStartBrief={setup.startBrief}
          onSkip={setup.complete}
          onDismissTip={setup.dismissWorkbench}
        />
      )}
    </div>
  );
}

export default App;
