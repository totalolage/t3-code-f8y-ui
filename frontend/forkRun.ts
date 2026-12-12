import { appAtomRegistry as registry } from "./rpc/atomRegistry";
import { primaryEnvironmentIdAtom } from "./state/primaryEnvironment";
import { environmentSummaries } from "./state/presentation";
import { serverEnvironment } from "./state/server";

export function connected(host: string) {
  const primary = registry.get(primaryEnvironmentIdAtom);
  return (
    primary === host &&
    registry.get(environmentSummaries.connectedEnvironmentIdsAtom).includes(primary)
  );
}

export async function verifyRun(
  request: {
    runId: string;
    id: string;
    host: string;
    generation: string;
    target: string;
  },
  active: () => boolean,
  health = false,
) {
  const environmentId = registry.get(primaryEnvironmentIdAtom);
  if (!environmentId || environmentId !== request.host)
    throw new Error("Local environment unavailable");
  const atom = serverEnvironment.workflowRun({ environmentId, input: { runId: request.runId } });
  const release = registry.mount(atom);
  try {
    for (let i = 0; i < 900; i++) {
      if (!active()) throw new Error("Restart cancelled");
      const state = registry.get(atom);
      if (state._tag === "Success") {
        const { run } = state.value;
        if (run.status === "completed") {
          const r = run.result;
          if (
            health &&
            run.workflow === "frontend-v1" &&
            run.runId === request.runId &&
            r &&
            typeof r === "object" &&
            "generation" in r &&
            r.generation === request.generation &&
            "target" in r &&
            r.target === request.target
          )
            return;
          if (
            run.workflow === "frontend-v1" &&
            run.runId === request.runId &&
            r &&
            typeof r === "object" &&
            "id" in r &&
            r.id === request.id &&
            "target" in r &&
            r.target === request.target &&
            "generation" in r &&
            r.generation === request.generation &&
            "action" in r &&
            r.action === "prepare" &&
            "recipe" in r &&
            r.recipe === 1 &&
            "digest" in r &&
            typeof r.digest === "string" &&
            /^[a-f0-9]{64}$/.test(r.digest) &&
            "host" in r &&
            r.host === request.host &&
            "tip" in r &&
            "commit" in r &&
            "base" in r &&
            [r.tip, r.commit, r.base].every(
              (value) => typeof value === "string" && /^[a-f0-9]{40}$/.test(value),
            )
          )
            return;
          throw new Error("Invalid frontend receipt");
        }
        if (run.status !== "running" && run.status !== "waiting") break;
      }
      await new Promise<void>((resolve) => window.setTimeout(resolve, 2000));
      registry.refresh(atom);
    }
    throw new Error("Check frontend workflow " + request.runId + " and retry.");
  } finally {
    release();
  }
}
