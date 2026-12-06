import { useCallback, useEffect, useState } from "react";

const STORAGE_PREFIX = "vibeprompt_setup_v1:";

export type SetupPhase = "idle" | "intro" | "brief" | "workbench" | "done";

function storageKey(userId: string) {
  return `${STORAGE_PREFIX}${userId}`;
}

function readSeen(userId: string): boolean {
  try {
    return localStorage.getItem(storageKey(userId)) === "done";
  } catch {
    return false;
  }
}

function writeSeen(userId: string) {
  try {
    localStorage.setItem(storageKey(userId), "done");
  } catch {
    /* ignore quota / private mode */
  }
}

type Options = {
  userId: string | null | undefined;
  authLoading: boolean;
  projectCount: number;
  hasOpenProject: boolean;
  listReady: boolean;
};

/**
 * First-login setup: intro → create brief → workbench tip.
 * Skips when the user already completed setup or already has projects.
 */
export function useSetupWalkthrough({
  userId,
  authLoading,
  projectCount,
  hasOpenProject,
  listReady,
}: Options) {
  const [phase, setPhase] = useState<SetupPhase>("idle");

  useEffect(() => {
    if (authLoading || !listReady) return;
    if (!userId) {
      setPhase("idle");
      return;
    }
    if (readSeen(userId)) {
      setPhase("done");
      return;
    }
    setPhase((current) => {
      // Mid-tour: keep going even after the first project is created.
      if (current === "intro" || current === "brief" || current === "workbench") {
        return current;
      }
      // Returning accounts with work already: skip the tour.
      if (projectCount > 0) {
        writeSeen(userId);
        return "done";
      }
      return "intro";
    });
  }, [authLoading, listReady, userId, projectCount]);

  // After they create a project, show the workbench tip.
  useEffect(() => {
    if (phase !== "brief") return;
    if (hasOpenProject) setPhase("workbench");
  }, [phase, hasOpenProject]);

  const complete = useCallback(() => {
    if (userId) writeSeen(userId);
    setPhase("done");
  }, [userId]);

  const startBrief = useCallback(() => {
    setPhase("brief");
  }, []);

  const dismissWorkbench = useCallback(() => {
    complete();
  }, [complete]);

  return {
    phase,
    active: phase === "intro" || phase === "brief" || phase === "workbench",
    startBrief,
    dismissWorkbench,
    complete,
  };
}
