import { useEscapeKey } from "../hooks/useEscapeKey";
import type { SetupPhase } from "../hooks/useSetupWalkthrough";

type Props = {
  phase: SetupPhase;
  allocated: number;
  hasMessages?: boolean;
  onStartBrief: () => void;
  onSkip: () => void;
  onDismissTip: () => void;
};

const INTRO_STEPS = [
  {
    n: "01",
    title: "Brief the problem",
    body: "Name the product, who is stuck, and the stack you think you need.",
  },
  {
    n: "02",
    title: "Argue with evidence",
    body: "Grill challenges weak assumptions. Reply with constraints, numbers, or artifacts.",
  },
  {
    n: "03",
    title: "Export when ready",
    body: "Clear findings through the Readiness Gate, then export an agent spec.",
  },
];

export function SetupWalkthrough({
  phase,
  allocated,
  hasMessages = false,
  onStartBrief,
  onSkip,
  onDismissTip,
}: Props) {
  useEscapeKey(onSkip, phase === "intro");
  useEscapeKey(onDismissTip, phase === "workbench");

  if (phase === "intro") {
    return (
      <div
        className="modal-backdrop setup-backdrop"
        role="presentation"
        onClick={onSkip}
      >
        <div
          className="modal setup-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="setup-title"
          onClick={(e) => e.stopPropagation()}
        >
          <p className="section-label setup-kicker">First session</p>
          <h3 id="setup-title">Set up your first Grill</h3>
          <p className="setup-lead">
            VibePrompt stress-tests scope and stack before you burn coding-agent
            tokens. You have {allocated} free generations to start.
          </p>
          <ol className="setup-steps">
            {INTRO_STEPS.map((step) => (
              <li key={step.n} className="setup-step">
                <span className="setup-step-n mono" aria-hidden>
                  {step.n}
                </span>
                <div>
                  <strong>{step.title}</strong>
                  <p>{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="modal-actions setup-actions">
            <button className="btn btn-ghost" type="button" onClick={onSkip}>
              Skip
            </button>
            <button className="btn" type="button" onClick={onStartBrief} autoFocus>
              Create project brief
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (phase === "workbench") {
    return (
      <div className="setup-coach" role="status">
        <div className="setup-coach-body">
          <p className="section-label">Step 2 of 2</p>
          <p className="setup-coach-title">
            {hasMessages ? "Use the workbench" : "Send your first assertion"}
          </p>
          <p className="muted">
            {hasMessages
              ? "Findings land in the inspector on the right. Clear blockers through the Readiness Gate, then Export Agent Spec."
              : "State the problem, stack, or a decision you want challenged. Grill replies with findings in the inspector."}
          </p>
        </div>
        <button
          className="btn btn-ghost btn-sm"
          type="button"
          onClick={onDismissTip}
        >
          Got it
        </button>
      </div>
    );
  }

  return null;
}
