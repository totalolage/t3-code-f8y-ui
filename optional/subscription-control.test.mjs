// Scoped tests for subscription-control.ts. A fake CLI (cp.execFile replaced) and a fake daemon on an
// ephemeral 127.0.0.1 port stand in for Exangelos; no real daemon, keychain or subscription is touched.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import cp from "node:child_process";
import { homedir } from "node:os";
import http from "node:http";

class Stopped extends Error {}
const steps = [];
const op = (value) => ({ ...value, *[Symbol.iterator]() { return yield this; } });
globalThis.T3 = {
  workflow: (name, options, body) => ({ name, options, body }),
  step: (name, options, effect) => op({ name, options, effect, kind: "step" }),
  stop: (reason) => op({ kind: "stop", reason }),
  webhook: (name, options) => ({ name, options }),
  WebhookRequest: { schema: "WebhookRequest" },
};
globalThis.Schema = { Struct: (f) => ({ f }), String: "S", Boolean: "B", optional: (s) => ({ optional: s }) };
globalThis.Effect = {
  promise: (f) => ({ kind: "promise", f }),
  fn: (gen) => (...args) => ({ kind: "gen", gen: () => gen(...args) }),
};
// Drives the body: a step's effect runs (or comes from the journal), stop throws.
async function runBody(handle, request, journal = new Map()) {
  const it = handle.body(request).gen();
  let next = it.next();
  while (!next.done) {
    const op = next.value;
    if (op.kind === "stop") throw new Stopped(op.reason);
    if (op.kind !== "step") throw new Error("unexpected op");
    steps.push(op.name);
    let value;
    if (journal.has(op.name)) value = journal.get(op.name);
    else {
      value = await op.effect.f();
      journal.set(op.name, value);
    }
    next = it.next(value);
  }
  return next.value;
}

const bridge = await import("./subscription-control.ts");
const { subscriptionControl, parseRequest, keyOf, freshness, apply, CLI } = bridge;

const TOKEN = "Ctl_" + "a".repeat(40);
const REQ = "6f1c2a8e-3b4d-4e5f-9a0b-1c2d3e4f5a6b";
const T0 = 1_765_800_000_000;
let now = T0;
const clock = () => now;
const realNow = Date.now;
const realExecFile = cp.execFile;

const body = (over = {}) => JSON.stringify({
  requestId: REQ,
  id: "sub_01jf6y2q8t0j8v5q3x5w8d3b9k",
  action: "pause",
  expectedTarget: { harness: "t3", sessionId: "00000000-0000-4000-8000-000000000001" },
  expectedRevision: "r1-4b0c1e6a9f2d7c35",
  issuedAt: T0,
  ...over,
});
const hook = (text = body(), method = "POST") => ({ method, headers: {}, query: "", body: text });

let cli; // { calls, output | error, onCall? }
let daemon; // { server, port, requests, reply }
function fakeCli(output, extra = {}) {
  cli = { calls: [], output, ...extra };
  cp.execFile = (file, args, options, callback) => {
    cli.calls.push({ file, args, options });
    cli.onCall?.();
    setImmediate(() => cli.error ? callback(cli.error, "", "secret stderr " + TOKEN) : callback(null, typeof cli.output === "string" ? cli.output : JSON.stringify(cli.output), ""));
    return { stdin: { end() {} } };
  };
}
async function startDaemon(reply) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let text = "";
    req.on("data", (c) => (text += c));
    req.on("end", () => {
      requests.push({ method: req.method, url: req.url, headers: req.headers, body: text, remote: req.socket.remoteAddress });
      daemon.reply(req, res);
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  daemon = { server, port: server.address().port, requests, reply };
  return daemon;
}
const json = (res, status, value, headers = {}) => {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(value));
};
const access = (port, over = {}) => ({ enabled: true, controlEnabled: true, url: `http://127.0.0.1:${port}`, origins: ["t3code://app"], token: "read_" + "b".repeat(40), controlToken: TOKEN, ...over });
const row = { id: "sub_01jf6y2q8t0j8v5q3x5w8d3b9k", state: { _tag: "Paused" }, parameters: { issue: "DEMO-1" }, revision: "r1-0000000000000001" };

beforeEach(async () => {
  now = T0;
  steps.length = 0;
  Date.now = clock;
  await startDaemon((req, res) => json(res, 200, { applied: true, subscription: row }));
  fakeCli(access(daemon.port));
});
afterEach(async () => {
  Date.now = realNow;
  cp.execFile = realExecFile;
  await new Promise((r) => daemon.server.close(r));
});

test("registers version 1 webhook apply keyed by requestId", () => {
  assert.equal(subscriptionControl.name, "subscription-control");
  assert.equal(subscriptionControl.options.version, 1);
  const [trigger] = subscriptionControl.options.triggers;
  assert.equal(trigger.name, "apply");
  assert.equal(trigger.options.key(hook()), REQ);
  assert.equal(trigger.options.key(hook(body({ requestId: REQ.toUpperCase() }))), REQ);
  assert.match(keyOf(hook("not json")), /^invalid\/[0-9a-f]{64}$/);
  assert.equal(keyOf(hook("not json")), keyOf(hook("not json")));
});

test("parses exactly the allowed shape for t3 and t3-workflow targets", () => {
  const ok = parseRequest(hook());
  assert.deepEqual(ok, JSON.parse(body()));
  const wf = parseRequest(hook(body({ action: "resume", expectedTarget: { harness: "t3-workflow", sessionId: "run_8f2/sample-watch/wake-run_8f2" } })));
  assert.equal(wf.invalid, undefined);
  assert.equal(parseRequest(hook(body({ action: "cancel" }))).action, "cancel");
});

test("refuses everything outside the narrow shape", () => {
  const bad = [
    body({ extra: 1 }),
    body({ url: "http://evil" }),
    body({ token: TOKEN }),
    JSON.stringify({ ...JSON.parse(body()), issuedAt: undefined }),
    body({ action: "delete" }),
    body({ action: "ack" }),
    body({ id: "sub_ABC" }),
    body({ id: "sub_a/../../x" }),
    body({ id: "x" }),
    body({ expectedRevision: "r2-4b0c1e6a9f2d7c35" }),
    body({ expectedRevision: "r1-4B0C1E6A9F2D7C35" }),
    body({ expectedTarget: null }),
    body({ expectedTarget: { harness: "codex", sessionId: "abc" } }),
    body({ expectedTarget: { harness: "claude-code", sessionId: "abc" } }),
    body({ expectedTarget: { harness: "mine", sessionId: "abc" } }),
    body({ expectedTarget: { harness: "t3", sessionId: "a/b" } }),
    body({ expectedTarget: { harness: "t3", sessionId: "" } }),
    body({ expectedTarget: { harness: "t3", sessionId: "abc", extra: 1 } }),
    body({ expectedTarget: { harness: "t3-workflow", sessionId: "run/wf" } }),
    body({ expectedTarget: { harness: "t3-workflow", sessionId: "run/wf/ch/x" } }),
    body({ expectedTarget: ["t3", "abc"] }),
    body({ issuedAt: "1765800000000" }),
    body({ issuedAt: 1.5 }),
    body({ issuedAt: -1 }),
    `{"__proto__":{"x":1},${body().slice(1)}`,
  ];
  for (const text of bad) {
    const parsed = parseRequest(hook(text));
    assert.equal(parsed.invalid, true, text.slice(0, 120));
    assert.equal(parsed.requestId, REQ, text.slice(0, 120));
  }
  for (const text of ["nope", "[]", "null", body({ requestId: "not-a-uuid" }), body({ requestId: 7 })]) {
    assert.deepEqual(parseRequest(hook(text)), { invalid: true });
  }
  assert.deepEqual(parseRequest(hook(body(), "GET")), { invalid: true });
  assert.deepEqual(parseRequest(hook(body() + " ".repeat(4096))), { invalid: true });
});

test("freshness window: 60 s old and 5 s ahead", () => {
  assert.equal(freshness(T0, T0 + 60_000), undefined);
  assert.equal(freshness(T0, T0 + 60_001), "stale_request");
  assert.equal(freshness(T0 + 5_000, T0), undefined);
  assert.equal(freshness(T0 + 5_001, T0), "future_request");
});

test("posts once to the loopback daemon with the fixed origin, control token and minimal body", async () => {
  const result = await runBody(subscriptionControl, hook());
  assert.deepEqual(result, { requestId: REQ, ok: true });
  assert.deepEqual(steps, ["apply"]);
  assert.equal(cli.calls.length, 1);
  assert.equal(cli.calls[0].file, CLI);
  assert.equal(CLI, `${homedir()}/.local/bin/exangelos`);
  assert.deepEqual(cli.calls[0].args, ["settings", "local-api", "--control", "--json"]);
  assert.equal(cli.calls[0].options.shell, false);
  assert.equal(daemon.requests.length, 1);
  const [sent] = daemon.requests;
  assert.equal(sent.method, "POST");
  assert.equal(sent.url, "/v1/subscriptions/sub_01jf6y2q8t0j8v5q3x5w8d3b9k/pause");
  assert.equal(sent.remote, "127.0.0.1");
  assert.equal(sent.headers.host, `127.0.0.1:${daemon.port}`);
  assert.equal(sent.headers.origin, "t3code://app");
  assert.equal(sent.headers.authorization, `Bearer ${TOKEN}`);
  assert.equal(sent.headers["content-type"], "application/json");
  assert.equal(sent.headers.cookie, undefined);
  assert.deepEqual(JSON.parse(sent.body), {
    expectedRevision: "r1-4b0c1e6a9f2d7c35",
    expectedTarget: { harness: "t3", sessionId: "00000000-0000-4000-8000-000000000001" },
  });
  assert.ok(!JSON.stringify(result).includes(TOKEN));
});

test("applied false (already there) is ok and the row is not journaled", async () => {
  daemon.reply = (req, res) => json(res, 200, { applied: false, subscription: row });
  const result = await runBody(subscriptionControl, hook(body({ action: "resume" })));
  assert.deepEqual(result, { requestId: REQ, ok: true });
  assert.equal(daemon.requests[0].url.endsWith("/resume"), true);
});

test("passes allowlisted daemon errors with their contract status, drops the rest", async () => {
  const cases = [
    [409, { error: "revision_mismatch", message: "changed", subscription: row }, "revision_mismatch"],
    [409, { error: "target_mismatch", message: "m", subscription: row }, "target_mismatch"],
    [409, { error: "backlog_over_limit", message: "m", pending: 40, through: 3, subscription: row }, "backlog_over_limit"],
    [409, { error: "not_allowed", state: "Ended", subscription: row }, "not_allowed"],
    [405, { error: "method_not_allowed", message: "off" }, "method_not_allowed"],
    [401, { error: "unauthorized", message: "m" }, "unauthorized"],
    [403, { error: "origin_not_allowed", message: "m" }, "origin_not_allowed"],
    [404, { error: "not_found", message: "m" }, "not_found"],
    [500, { error: "not_found", message: "m" }, "unexpected_response"],
    [409, { error: "something_new", message: TOKEN }, "unexpected_response"],
    [409, { error: { nested: 1 } }, "unexpected_response"],
    [500, { message: "/private/secret" }, "unexpected_response"],
  ];
  for (const [status, value, expected] of cases) {
    daemon.reply = (req, res) => json(res, status, value);
    const result = await apply(parseRequest(hook()), clock);
    assert.deepEqual(result, { requestId: REQ, ok: false, error: expected }, `${status} ${JSON.stringify(value)}`);
  }
  daemon.reply = (req, res) => { res.writeHead(400); res.end("<html>"); };
  assert.equal((await apply(parseRequest(hook()), clock)).error, "unexpected_response");
  daemon.reply = (req, res) => json(res, 200, { ok: true });
  assert.equal((await apply(parseRequest(hook()), clock)).error, "outcome_unknown");
});

test("never follows a redirect", async () => {
  const other = await new Promise((resolve) => {
    const hits = [];
    const s = http.createServer((req, res) => { hits.push(req.url); res.end(); });
    s.listen(0, "127.0.0.1", () => resolve({ s, hits }));
  });
  daemon.reply = (req, res) => json(res, 307, { error: "moved" }, { location: `http://127.0.0.1:${other.s.address().port}/steal` });
  const result = await apply(parseRequest(hook()), clock);
  assert.deepEqual(result, { requestId: REQ, ok: false, error: "unexpected_response" });
  assert.deepEqual(other.hits, []);
  await new Promise((r) => other.s.close(r));
});

test("a lost response is outcome_unknown and is not retried", async () => {
  daemon.reply = (req) => req.socket.destroy();
  const result = await runBody(subscriptionControl, hook());
  assert.deepEqual(result, { requestId: REQ, ok: false, error: "outcome_unknown" });
  assert.equal(daemon.requests.length, 1);
});

test("a refused connection is daemon_unreachable", async () => {
  const port = daemon.port;
  await new Promise((r) => daemon.server.close(r));
  fakeCli(access(port));
  const result = await apply(parseRequest(hook()), clock);
  assert.deepEqual(result, { requestId: REQ, ok: false, error: "daemon_unreachable" });
  await startDaemon(() => {});
});

test("only a loopback http URL and a well-formed control token from the CLI are used", async () => {
  const bad = [
    { enabled: false },
    access(daemon.port, { enabled: "true" }),
    access(daemon.port, { url: `http://localhost:${daemon.port}` }),
    access(daemon.port, { url: `https://127.0.0.1:${daemon.port}` }),
    access(daemon.port, { url: `http://127.0.0.1:${daemon.port}/v1` }),
    access(daemon.port, { url: `http://127.0.0.1:${daemon.port}@evil.example` }),
    access(daemon.port, { url: `http://10.0.0.1:${daemon.port}` }),
    access(daemon.port, { url: `http://[::1]:${daemon.port}` }),
    access(daemon.port, { url: "http://127.0.0.1:70000" }),
    access(daemon.port, { url: "http://127.0.0.1:0" }),
    access(daemon.port, { controlEnabled: false }),
    access(daemon.port, { controlToken: undefined }),
    access(daemon.port, { controlToken: "short" }),
    access(daemon.port, { controlToken: TOKEN + "\r\nx-evil: 1" }),
    "not json",
    "[]",
  ];
  for (const output of bad) {
    fakeCli(output);
    const result = await apply(parseRequest(hook()), clock);
    assert.deepEqual(result, { requestId: REQ, ok: false, error: "control_unavailable" }, JSON.stringify(output));
  }
  fakeCli(access(daemon.port), { error: Object.assign(new Error("exit 1"), { code: 1 }) });
  const failed = await apply(parseRequest(hook()), clock);
  assert.deepEqual(failed, { requestId: REQ, ok: false, error: "control_unavailable" });
  assert.equal(daemon.requests.length, 0);
});

test("stale or future requests never read the credential or post", async () => {
  now = T0 + 60_001;
  assert.deepEqual(await runBody(subscriptionControl, hook()), { requestId: REQ, ok: false, error: "stale_request" });
  now = T0 - 5_001;
  assert.deepEqual(await runBody(subscriptionControl, hook()), { requestId: REQ, ok: false, error: "future_request" });
  assert.equal(cli.calls.length, 0);
  assert.equal(daemon.requests.length, 0);
});

test("a request that goes stale while the CLI runs is not posted", async () => {
  now = T0 + 59_000;
  cli.onCall = () => { now = T0 + 61_000; };
  assert.deepEqual(await apply(parseRequest(hook()), clock), { requestId: REQ, ok: false, error: "stale_request" });
  assert.equal(cli.calls.length, 1);
  assert.equal(daemon.requests.length, 0);
});

test("replay: a journaled step is not re-run; a step re-run after a crash rechecks freshness", async () => {
  const journal = new Map();
  assert.deepEqual(await runBody(subscriptionControl, hook(), journal), { requestId: REQ, ok: true });
  now = T0 + 10 * 60_000;
  assert.deepEqual(await runBody(subscriptionControl, hook(), journal), { requestId: REQ, ok: true });
  assert.equal(daemon.requests.length, 1);
  // Crash mid-step: nothing journaled, the engine runs the step again later.
  assert.deepEqual(await runBody(subscriptionControl, hook(), new Map()), { requestId: REQ, ok: false, error: "stale_request" });
  assert.equal(daemon.requests.length, 1);
});

test("invalid payloads: stop without a requestId, invalid_request result without any step otherwise", async () => {
  await assert.rejects(runBody(subscriptionControl, hook("{}")), Stopped);
  assert.deepEqual(await runBody(subscriptionControl, hook(body({ action: "delete" }))), { requestId: REQ, ok: false, error: "invalid_request" });
  assert.deepEqual(steps, []);
  assert.equal(cli.calls.length, 0);
});

test("results carry only requestId, ok and error", async () => {
  const outcomes = [];
  outcomes.push(await apply(parseRequest(hook()), clock));
  daemon.reply = (req, res) => json(res, 409, { error: "revision_mismatch", message: TOKEN, subscription: row });
  outcomes.push(await apply(parseRequest(hook()), clock));
  fakeCli(access(daemon.port), { error: new Error(TOKEN) });
  outcomes.push(await apply(parseRequest(hook()), clock));
  for (const result of outcomes) {
    assert.ok(Object.keys(result).every((k) => ["requestId", "ok", "error"].includes(k)));
    assert.ok(!JSON.stringify(result).includes(TOKEN));
    assert.ok(!JSON.stringify(result).includes(String(daemon.port)));
  }
});
