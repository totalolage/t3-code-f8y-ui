const version = import.meta.env.APP_VERSION;
const key = "frontend-v1";
const recovery = "Retry or use View → Restore Bundled Frontend.";
const delay = () => new Promise<void>((resolve) => window.setTimeout(resolve, 1500));
const network = {
  credentials: "omit",
  redirect: "error",
  cache: "no-store",
  referrerPolicy: "no-referrer",
} as const;

export function installed() {
  return import.meta.env.PROD && typeof window !== "undefined" && window.desktopBridge;
}

function identity() {
  const marker = document.querySelector<HTMLMetaElement>('meta[name="frontend-v1"]');
  if (!marker?.content || !marker.dataset.host) throw new Error("Missing frontend identity");
  return { generation: marker.content, host: marker.dataset.host };
}

function configure() {
  const dialog = document.createElement("dialog");
  const input = document.createElement("input");
  input.type = "password";
  input.autocomplete = "off";
  input.placeholder = "/api/hooks/…";
  const save = document.createElement("button");
  save.textContent = "Save locally";
  save.onclick = () => {
    const path = input.value.trim();
    if (!/^\/api\/hooks\/wf-frontend-v1\.update\/[\w-]+$/.test(path)) {
      input.setCustomValidity("Paste the frontend-v1 hook path only.");
      input.reportValidity();
      return;
    }
    localStorage.setItem(key + identity().host, path);
    dialog.close();
    if (didMount) void mounted().catch(() => undefined);
  };
  dialog.onclose = () => dialog.remove();
  dialog.append("Frontend workflow · private hook path ", input, save);
  document.body.append(dialog);
  dialog.showModal();
}

function primaryOrigin() {
  let base: string | null | undefined;
  try {
    base = window.desktopBridge
      ?.getLocalEnvironmentBootstraps()
      .find((entry) => entry.id === "primary")?.httpBaseUrl;
  } catch {
    return null;
  }
  if (!base) return null;
  const url = new URL(base);
  if (url.protocol !== "http:" || !["127.0.0.1", "[::1]", "localhost"].includes(url.hostname))
    throw new Error("Expected local server");
  return url.origin;
}

// The desktop can open the old index before its primary backend starts listening.
// Retry only discovery. A rejected or lost POST must never trigger another delivery here.
async function verifiedOrigin(host: string, coldStart: boolean) {
  const attempts = coldStart ? 21 : 1;
  for (let i = 0; i < attempts; i++) {
    if (i > 0) await delay();
    const origin = primaryOrigin();
    if (!origin) continue;
    const descriptor = await fetch(origin + "/.well-known/t3/environment", {
      ...network,
      signal: AbortSignal.timeout(coldStart ? 2000 : 10000),
    }).catch(() => null);
    if (!descriptor || [408, 502, 503, 504].includes(descriptor.status)) continue;
    if (!descriptor.ok) throw new Error("Wrong local server");
    // A cold server can disconnect after headers. Only transport failures are retryable.
    const body = await descriptor.text().catch(() => null);
    if (body === null) continue;
    if (JSON.parse(body)?.environmentId !== host) throw new Error("Wrong local server");
    if (primaryOrigin() === origin) return origin;
  }
  throw new Error("Local server unavailable");
}

async function request(action: "prepare" | "activate" | "healthy", target: string) {
  const { generation, host } = identity();
  const path = localStorage.getItem(key + host);
  if (!path || !/^\/api\/hooks\/wf-frontend-v1\.update\/[\w-]+$/.test(path))
    throw new Error("Press Ctrl+Alt+U to configure the frontend workflow.");
  const origin = await verifiedOrigin(host, action === "activate");
  const attempt = [key, generation, action, target].join("/");
  // Every restart intent requires fresh verification, even while a cancelled POST settles.
  const previous = action === "prepare" ? null : localStorage.getItem(attempt);
  // oxlint-disable-next-line effecttsgo/crypto-random-uuid -- Bootstrap runs before the app runtime exists.
  const id = previous ?? crypto.randomUUID();
  if (action !== "prepare") localStorage.setItem(attempt, id);
  const response = await fetch(origin + path, {
    ...network,
    method: "POST",
    body: JSON.stringify({ id, action, target, generation, host }),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (response?.status !== 202) throw new Error("Check Labs → Workflows and the local hook.");
  const { runId } = await response.json();
  if (typeof runId !== "string" || !runId) throw new Error("Missing workflow run");
  return { runId, id, attempt, host, generation, target };
}

export async function beforeMain() {
  const bridge = installed();
  if (!bridge) return;
  document.documentElement.dataset.frontend = `frontend-version:${import.meta.env.APP_VERSION}`;
  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey && event.altKey && event.code === "KeyU") configure();
  });
  const panel = document.createElement("div");
  const message = document.createElement("p");
  const retry = document.createElement("button");
  retry.textContent = "Retry";
  panel.append(message, retry);
  let attempt = "";
  retry.onclick = () => {
    if (attempt) localStorage.removeItem(attempt);
    location.reload();
  };
  try {
    const { currentVersion } = await bridge.getUpdateState();
    if (currentVersion === version) return;
    document.getElementById("boot-shell")?.replaceChildren(panel);
    message.textContent = "Waiting for the local server… " + recovery;
    const run = await request("activate", currentVersion);
    attempt = run.attempt;
    message.textContent =
      "Preparing frontend for " + currentVersion + "… Workflow " + run.runId + " · " + recovery;
    for (let i = 0; i < 1200; i++) {
      await delay();
      const progress = await fetch("/frontend-progress.json", {
        ...network,
        signal: AbortSignal.timeout(5000),
      })
        .then((r) => r.json())
        .catch(() => null);
      if (progress?.id === run.id) {
        message.textContent =
          "Frontend " +
          currentVersion +
          " · " +
          progress.phase +
          " · " +
          run.runId +
          " · " +
          recovery;
        if (progress.phase === "failed") throw new Error("Inspect frontend workflow " + run.runId);
      }
      const marker = await fetch("/frontend.json", {
        ...network,
        signal: AbortSignal.timeout(10000),
      })
        .then((r) => r.json())
        .catch(() => null);
      if (
        marker?.target !== currentVersion ||
        marker.generation === run.generation ||
        !marker.generation
      )
        continue;
      const reloadKey = key + "/reload";
      if (sessionStorage.getItem(reloadKey) === marker.generation) break;
      sessionStorage.setItem(reloadKey, marker.generation);
      location.reload();
      return await new Promise<never>(() => {});
    }
    throw new Error("Activation timed out");
  } catch (error) {
    document.getElementById("boot-shell")?.replaceChildren(panel);
    message.textContent = String(error) + " " + recovery;
    return await new Promise<never>(() => {});
  }
}

let didMount = false;
export async function mounted() {
  didMount = true;
  if (!installed() || !localStorage.getItem(key + identity().host)) return;
  const acknowledged = key + "/healthy/" + identity().generation;
  if (localStorage.getItem(acknowledged)) return;
  const { connected } = await import("./forkRun");
  for (let i = 0; i < 80; i++) {
    if (connected(identity().host)) {
      const receipt = await request("healthy", version);
      const { verifyRun } = await import("./forkRun");
      try {
        await verifyRun(receipt, () => true, true);
        localStorage.setItem(acknowledged, "yes");
      } finally {
        localStorage.removeItem(receipt.attempt);
      }
      return;
    }
    await delay();
  }
}

export async function prepare(expected?: string) {
  const bridge = installed();
  if (!bridge) return expected;
  const state = await bridge.getUpdateState();
  const target = state.downloadedVersion;
  if (!target || (expected && expected !== target))
    throw new Error("Desktop download changed. Retry.");
  const dialog = document.createElement("dialog");
  const cancel = document.createElement("button");
  cancel.textContent = "Cancel restart";
  cancel.onclick = () => dialog.close();
  dialog.append("Preparing frontend for " + target + "… ", cancel);
  document.body.append(dialog);
  dialog.showModal();
  try {
    const run = await request("prepare", target);
    dialog.prepend("Workflow " + run.runId + " · ");
    const { verifyRun } = await import("./forkRun");
    await verifyRun(run, () => dialog.open);
    if ((await bridge.getUpdateState()).downloadedVersion !== target || !dialog.open)
      throw new Error("Desktop download changed. Retry.");
    return target;
  } catch (error) {
    // Restore reloads the window. Leave installation to the stock update flow.
    if (dialog.open && bridge.restoreBundledFrontend) {
      dialog.close();
      const fallback = document.createElement("dialog");
      const stay = document.createElement("button");
      stay.textContent = "Stay on this version";
      stay.onclick = () => fallback.close();
      const restore = document.createElement("button");
      restore.textContent = "Switch to bundled frontend";
      restore.onclick = () => {
        fallback.close();
        void bridge.restoreBundledFrontend?.();
      };
      fallback.onclose = () => fallback.remove();
      fallback.append(
        "Could not verify the frontend for " +
          target +
          ". Switching reloads this window. Install the update from the bundled frontend.",
        stay,
        restore,
      );
      document.body.append(fallback);
      fallback.showModal();
    }
    throw error;
  } finally {
    dialog.remove();
  }
}
