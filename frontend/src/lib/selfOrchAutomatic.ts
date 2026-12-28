import type { SelfOrchRun, SelfOrchTask } from "../types";
import { runSelfOrchAutomaticTask } from "./selfOrchExtension";

export type AutomaticApi = {
  handoff: (taskId: string) => Promise<SelfOrchRun>;
  submit: (taskId: string, content: string) => Promise<SelfOrchRun>;
  retry: (taskId: string) => Promise<SelfOrchRun>;
  reroute: (taskId: string, workerId?: string) => Promise<SelfOrchRun>;
  rateLimit: (taskId: string) => Promise<SelfOrchRun>;
};

export type AutomaticProgress = {
  run: SelfOrchRun;
  note: string;
};

function taskById(run: SelfOrchRun, taskId: string): SelfOrchTask {
  const task = run.tasks.find((item) => item.id === taskId);
  if (!task) throw new Error(`Task ${taskId} disappeared from the run.`);
  return task;
}

async function assignConfirmedWorker(
  run: SelfOrchRun,
  task: SelfOrchTask,
  confirmed: Set<string>,
  api: AutomaticApi
): Promise<{ run: SelfOrchRun; task: SelfOrchTask }> {
  let currentRun = run;
  let current = task;
  const seen = new Set<string>();
  while (!confirmed.has(current.worker_id)) {
    const target = [...confirmed].find((workerId) => !seen.has(workerId));
    if (!target || seen.has(current.worker_id) || seen.size >= 4) {
      throw new Error(`No confirmed worker is available for ${current.title}.`);
    }
    seen.add(current.worker_id);
    currentRun = await api.reroute(current.id, target);
    current = taskById(currentRun, current.id);
  }
  return { run: currentRun, task: current };
}

async function executeTask(
  run: SelfOrchRun,
  task: SelfOrchTask,
  confirmed: Set<string>,
  api: AutomaticApi,
  onProgress: (progress: AutomaticProgress) => void
): Promise<SelfOrchRun> {
  let currentRun = run;
  let current = task;
  let validationRetries = 0;

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const assigned = await assignConfirmedWorker(currentRun, current, confirmed, api);
    currentRun = assigned.run;
    current = assigned.task;
    onProgress({
      run: currentRun,
      note: `Submitting ${current.title} to ${current.worker_name}.`,
    });
    if (current.status !== "waiting_for_result") {
      currentRun = await api.handoff(current.id);
      current = taskById(currentRun, current.id);
    }

    const result = await runSelfOrchAutomaticTask({
      workerId: current.worker_id,
      workerUrl: current.worker_url,
      prompt: current.prompt,
      taskId: current.id,
    });

    if (result.rateLimited || result.captcha || result.loggedIn === false) {
      confirmed.delete(current.worker_id);
      currentRun = await api.rateLimit(current.id);
      onProgress({
        run: currentRun,
        note: `${current.worker_name} cannot continue. Rerouting ${current.title}.`,
      });
      currentRun = await api.reroute(current.id);
      current = taskById(currentRun, current.id);
      continue;
    }

    if (!result.ok || !result.text?.trim()) {
      throw new Error(result.error || `${current.worker_name} returned no response.`);
    }

    onProgress({
      run: currentRun,
      note: `Copied the ${current.worker_name} response and pasted it into VibePrompt.`,
    });
    currentRun = await api.submit(current.id, result.text.trim());
    current = taskById(currentRun, current.id);
    if (current.status === "completed") {
      const next = currentRun.tasks.find((task) => task.status === "ready");
      onProgress({
        run: currentRun,
        note: next
          ? `${current.title} saved. Next, ${next.title} goes to ${next.worker_name}.`
          : `${current.title} validated.`,
      });
      return currentRun;
    }
    if (current.status === "failed_validation" && validationRetries < 1) {
      validationRetries += 1;
      currentRun = await api.retry(current.id);
      current = taskById(currentRun, current.id);
      onProgress({
        run: currentRun,
        note: `${current.title} failed validation. Retrying on ${current.worker_name}.`,
      });
      continue;
    }
    if (current.status === "failed_validation") {
      confirmed.delete(current.worker_id);
      currentRun = await api.reroute(current.id);
      current = taskById(currentRun, current.id);
      onProgress({
        run: currentRun,
        note: `${current.title} failed again. Rerouting to ${current.worker_name}.`,
      });
      continue;
    }
    return currentRun;
  }

  throw new Error(`Could not finish ${task.title}.`);
}

export async function runAutomaticOrchestration(opts: {
  run: SelfOrchRun;
  confirmedWorkerIds: string[];
  api: AutomaticApi;
  onProgress: (progress: AutomaticProgress) => void;
  shouldStop?: () => boolean;
}): Promise<SelfOrchRun> {
  const confirmed = new Set(opts.confirmedWorkerIds);
  if (!confirmed.size) {
    throw new Error("Confirm at least one signed-in worker with quota left.");
  }

  let run = opts.run;
  while (run.status !== "completed") {
    if (opts.shouldStop?.()) {
      throw new Error("Automatic run stopped.");
    }
    const ready = run.tasks.filter((task) =>
      ["ready", "failed_validation", "rate_limited", "waiting_for_result"].includes(task.status)
    );
    if (!ready.length) {
      break;
    }

    // One task at a time keeps the persisted run consistent. All worker tabs
    // are already open, so the next ready task can start immediately after.
    run = await executeTask(run, ready[0], confirmed, opts.api, opts.onProgress);
    opts.onProgress({
      run,
      note:
        run.status === "completed"
          ? "All tasks finished. Preparing the ZIP."
          : `${run.tasks.filter((task) => task.status === "completed").length}/${run.tasks.length} tasks complete.`,
    });
  }
  return run;
}
