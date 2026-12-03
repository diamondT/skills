#!/usr/bin/env bun
// Minimal, dependency-free ACP (Agent Client Protocol) client for local coding agents (pi via pi-acp, GitHub Copilot via `copilot --acp`).
// Speaks newline-delimited JSON-RPC 2.0 over the adapter's stdio.
import { parseArgs } from "node:util";
import { appendFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const { values: args } = parseArgs({
  options: {
    agent: { type: "string" },
    model: { type: "string" },
    thinking: { type: "string" },
    cwd: { type: "string" },
    prompt: { type: "string" },
    "prompt-file": { type: "string" },
    session: { type: "string" },
    log: { type: "string" },
    list: { type: "boolean", default: false },
    probe: { type: "boolean", default: false },
    models: { type: "string" },
    timeout: { type: "string" },
    permissions: { type: "string" },
    "approve-permissions": { type: "boolean", default: false }, // deprecated alias for --permissions allow
    help: { type: "boolean", short: "h", default: false },
  },
  strict: true,
});

const USAGE = "usage: bun acp-run.ts --agent <pi|copilot> --model <id> --thinking <level> --cwd <dir> (--prompt <text> | --prompt-file <file>) [--session <id>] [--log <file.ndjson>] [--timeout <seconds>] [--permissions <allow|reject>]\n       bun acp-run.ts --agent <pi|copilot> --list [--cwd <dir>]\n       bun acp-run.ts --agent <pi|copilot> --probe [--models <id,id,...>] [--cwd <dir>] [--timeout <seconds per model>]";

// Per-agent presets: adapter command (overridable via env) and default answer to permission requests.
const AGENTS: Record<string, { cmdEnv: string; cmd: string; permissions: "allow" | "reject" }> = {
  pi: { cmdEnv: "PI_ACP_CMD", cmd: "bunx pi-acp", permissions: "reject" },
  copilot: { cmdEnv: "COPILOT_ACP_CMD", cmd: "bunx @github/copilot --acp", permissions: "allow" },
};

function fail(msg: string, extra?: unknown): never {
  process.stderr.write("acp-run: " + msg + "\n");
  if (extra !== undefined) process.stderr.write(JSON.stringify(extra, null, 2) + "\n");
  cleanup();
  process.exit(2);
}

if (args.help) { console.log(USAGE); process.exit(0); }

const agentName = args.agent ?? "";
const preset = AGENTS[agentName];
if (!preset) fail("--agent must be one of: " + Object.keys(AGENTS).join(", ") + "\n" + USAGE);
const permissions = args.permissions ?? (args["approve-permissions"] ? "allow" : preset.permissions);
if (permissions !== "allow" && permissions !== "reject") fail("--permissions must be 'allow' or 'reject'");

// Probes default to a throwaway cwd so their sessions stay out of project session history.
const cwd = resolve(args.cwd ?? (args.probe ? mkdtempSync(join(tmpdir(), "acp-probe-")) : process.cwd()));
const logPath = args.log ? resolve(args.log) : undefined;
const log = (obj: unknown) => { if (logPath) appendFileSync(logPath, JSON.stringify(obj) + "\n"); };

let promptText: string | undefined;
if (!args.list && !args.probe) {
  if (!args.model || !args.thinking) fail("--model and --thinking are required\n" + USAGE);
  if (args["prompt-file"]) promptText = readFileSync(resolve(args["prompt-file"]), "utf8");
  else if (args.prompt !== undefined) promptText = args.prompt;
  if (!promptText?.trim()) fail("a non-empty --prompt or --prompt-file is required\n" + USAGE);
}

// ---- transport -------------------------------------------------------------
const cmd = (process.env[preset.cmdEnv]?.trim() || preset.cmd).split(/\s+/);
let child: ReturnType<typeof spawnAgent>;
function spawnAgent() { return Bun.spawn(cmd, { cwd, stdin: "pipe", stdout: "pipe", stderr: "pipe" }); }
try { child = spawnAgent(); }
catch (e: any) { fail("cannot start agent '" + agentName + "' (" + cmd.join(" ") + "): " + (e?.message ?? e)); }
let childStderr = "";
(async () => { const d = new TextDecoder(); for await (const c of child.stderr as any) childStderr += d.decode(c); })();

function cleanup() { try { child?.kill(); } catch {} }

let nextId = 1;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void; method: string }>();
const send = (msg: object) => { child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...msg }) + "\n"); child.stdin.flush(); };
function request(method: string, params: object): Promise<any> {
  const id = nextId++;
  return new Promise((res, rej) => { pending.set(id, { resolve: res, reject: rej, method }); send({ id, method, params }); });
}
const notify = (method: string, params: object) => send({ method, params });

let collecting: string | undefined; // session whose agent message chunks are being collected
let answer = "";
function onNotification(method: string, params: any) {
  log({ dir: "in", method, params });
  if (method === "session/update" && collecting && params?.sessionId === collecting) {
    const u = params?.update;
    if (u?.sessionUpdate === "agent_message_chunk" && u.content?.type === "text") answer += u.content.text;
  }
}

function onAgentRequest(id: number | string, method: string, params: any) {
  log({ dir: "in", id, method, params });
  if (method === "session/request_permission") {
    // Default comes from the agent preset; --permissions overrides it.
    const want = permissions;
    const opt = (params?.options ?? []).find((o: any) => String(o.kind).startsWith(want));
    process.stderr.write("acp-run: permission request " + (opt ? want + "ed" : "cancelled") + ": " + (params?.toolCall?.title ?? "?") + "\n");
    const result = opt ? { outcome: { outcome: "selected", optionId: opt.optionId } } : { outcome: { outcome: "cancelled" } };
    send({ id, result });
    log({ dir: "out", id, result });
    return;
  }
  send({ id, error: { code: -32601, message: "Method not supported by acp-run: " + method } });
}

(async () => {
  let buf = "";
  const dec = new TextDecoder();
  for await (const chunk of child.stdout as any) {
    buf += dec.decode(chunk, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      let msg: any;
      try { msg = JSON.parse(line); } catch { log({ dir: "in", nonJson: line }); continue; }
      if (msg.method !== undefined && msg.id !== undefined) onAgentRequest(msg.id, msg.method, msg.params);
      else if (msg.method !== undefined) onNotification(msg.method, msg.params);
      else if (msg.id !== undefined && pending.has(msg.id)) {
        const p = pending.get(msg.id)!;
        pending.delete(msg.id);
        log({ dir: "in", id: msg.id, method: p.method, result: msg.result, error: msg.error });
        msg.error ? p.reject(msg.error) : p.resolve(msg.result);
      }
    }
  }
})();

child.exited.then((code) => {
  for (const [, p] of pending) p.reject({ message: cmd.join(" ") + " exited (code " + code + ")" + (childStderr ? ": " + childStderr.trim().slice(-2000) : "") });
  pending.clear();
});

// tryCall rejects on error (probe mode handles it per model); call treats any error as a setup failure.
const tryCall = (method: string, params: object) => { log({ dir: "out", method, params }); return request(method, params); };
const call = async (method: string, params: object) => {
  try { return await tryCall(method, params); }
  catch (e: any) { fail(method + " failed: " + (e?.message ?? JSON.stringify(e)), e?.data); }
};

// ---- session config helpers ------------------------------------------------
type Opt = { value: string; name?: string };
const flatOptions = (opts: any[] = []): Opt[] =>
  opts.flatMap((o: any) => (Array.isArray(o?.options) ? flatOptions(o.options) : o?.value !== undefined ? [{ value: String(o.value), name: o.name }] : []));

function modelOption(session: any) {
  return (session?.configOptions ?? []).find((o: any) => o.category === "model" || o.id === "model");
}
function modelIds(session: any): string[] {
  const opt = modelOption(session);
  if (opt) return [...new Set(flatOptions(opt.options).map((o) => o.value))];
  return (session?.models?.availableModels ?? []).map((m: any) => m.modelId);
}
// Thinking: a "thought_level" config option (e.g. Copilot) or, failing that, session modes (pi-acp).
function thinkingOption(configOptions: any[] | undefined) {
  return (configOptions ?? []).find((o: any) => o.category === "thought_level");
}
function thinkingIds(session: any, configOptions = session?.configOptions): string[] {
  const opt = thinkingOption(configOptions);
  if (opt) return flatOptions(opt.options).map((o) => o.value);
  return (session?.modes?.availableModes ?? []).map((m: any) => m.id);
}

// ---- main -------------------------------------------------------------------
let sessionId: string | undefined = args.session;
let stopping = false;
function stop(reason: string) {
  if (stopping) return;
  stopping = true;
  process.stderr.write("acp-run: " + reason + ", cancelling\n");
  if (sessionId) { try { notify("session/cancel", { sessionId }); log({ dir: "out", method: "session/cancel", params: { sessionId } }); } catch {} }
  setTimeout(() => { cleanup(); process.exit(1); }, 5000);
}
process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));
if (args.timeout && !args.probe) setTimeout(() => stop("timeout after " + args.timeout + "s"), Number(args.timeout) * 1000);

// Setup (initialize + session) must finish in time: a missing login, a stuck download or a silent process must not hang the caller.
const SETUP_TIMEOUT_S = 120;
const setupTimer = setTimeout(() => fail("agent '" + agentName + "' did not respond within " + SETUP_TIMEOUT_S + "s (" + cmd.join(" ") + ")"), SETUP_TIMEOUT_S * 1000);

const init = await call("initialize", {
  protocolVersion: 1,
  clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
  clientInfo: { name: "acp-run", version: "0.2.0" },
});

const caps = init?.agentCapabilities ?? {};
const resumeMethod = !caps.loadSession && caps.sessionCapabilities?.resume ? "session/resume" : "session/load";
const session = sessionId
  ? await call(resumeMethod, { sessionId, cwd, mcpServers: [] })
  : await call("session/new", { cwd, mcpServers: [] });
sessionId = sessionId ?? session.sessionId;
clearTimeout(setupTimer);

if (args.list) {
  console.log(JSON.stringify({ agent: agentName, agentInfo: init?.agentInfo, models: modelIds(session), thinking: thinkingIds(session) }, null, 2));
  cleanup();
  process.exit(0);
}

// ---- probe: is each model actually answering? (listed != usable: quota, auth, rate limits) ----
async function setModelAndLowestThinking(sid: string, s: any, model: string) {
  const mo = modelOption(s);
  const r = mo
    ? await tryCall("session/set_config_option", { sessionId: sid, configId: mo.id, value: model })
    : await tryCall("session/set_model", { sessionId: sid, modelId: model });
  const opts = r?.configOptions ?? s?.configOptions;
  const lowest = thinkingIds(s, opts)[0];
  if (lowest === undefined) return;
  const to = thinkingOption(opts);
  if (to) await tryCall("session/set_config_option", { sessionId: sid, configId: to.id, value: lowest });
  else await tryCall("session/set_mode", { sessionId: sid, modeId: lowest });
}

async function probeModel(model: string): Promise<{ model: string; available: boolean; reason?: string }> {
  let sid: string | undefined;
  try {
    const s = await tryCall("session/new", { cwd, mcpServers: [] });
    sid = s.sessionId;
    const listed = modelIds(s);
    if (listed.length && !listed.includes(model)) return { model, available: false, reason: "unknown model" };
    await setModelAndLowestThinking(sid!, s, model);
    collecting = sid;
    answer = "";
    const secs = Number(args.timeout ?? 60);
    let timer: any;
    const timedOut = new Promise<"timeout">((r) => { timer = setTimeout(() => r("timeout"), secs * 1000); });
    const res = await Promise.race([tryCall("session/prompt", { sessionId: sid, prompt: [{ type: "text", text: "Reply with exactly: OK" }] }), timedOut]);
    clearTimeout(timer);
    collecting = undefined;
    if (res === "timeout") {
      try { notify("session/cancel", { sessionId: sid }); } catch {}
      return { model, available: false, reason: "timeout after " + secs + "s" };
    }
    const text = answer.trim();
    if (res?.stopReason !== "end_turn") return { model, available: false, reason: "stopReason " + (res?.stopReason ?? "unknown") + (text ? ": " + text.slice(0, 300) : "") };
    if (!text) return { model, available: false, reason: "empty reply" };
    if (!/\bOK\b/.test(text)) return { model, available: false, reason: text.slice(0, 300) };
    return { model, available: true };
  } catch (e: any) {
    collecting = undefined;
    return { model, available: false, reason: e?.message ?? JSON.stringify(e) };
  }
}

if (args.probe) {
  const wanted = args.models ? args.models.split(",").map((m) => m.trim()).filter(Boolean) : modelIds(session).filter((m) => m !== "auto");
  const probes = [];
  for (const m of [...new Set(wanted)]) probes.push(await probeModel(m));
  console.log(JSON.stringify({ agent: agentName, probes }));
  cleanup();
  process.exit(probes.some((p) => p.available) ? 0 : 1);
}

const models = modelIds(session);
if (models.length && !models.includes(args.model!)) fail("unknown model '" + args.model + "'. Available:", models);
const mOpt = modelOption(session);
// Always set the model, even if it matches the reported default (Copilot's reported default can differ from what it runs).
const setModel = mOpt
  ? await call("session/set_config_option", { sessionId, configId: mOpt.id, value: args.model })
  : await call("session/set_model", { sessionId, modelId: args.model });

// Available thinking levels can depend on the model; prefer the config options returned after setting it.
const configOptions = setModel?.configOptions ?? session?.configOptions;
const levels = thinkingIds(session, configOptions);
if (!levels.includes(args.thinking!)) fail("thinking level '" + args.thinking + "' not offered for this session. Available:", levels);
const tOpt = thinkingOption(configOptions);
if (tOpt) await call("session/set_config_option", { sessionId, configId: tOpt.id, value: args.thinking });
else await call("session/set_mode", { sessionId, modeId: args.thinking });

collecting = sessionId;
const res = await call("session/prompt", { sessionId, prompt: [{ type: "text", text: promptText }] });
collecting = undefined;

const stopReason = res?.stopReason ?? "unknown";
// pi-acp reports provider errors (quota, auth) as end_turn with no text; don't let that pass as success.
const error = stopReason === "end_turn" && !answer.trim() ? "empty reply (agent may have hit a provider error such as quota/auth; see log)" : undefined;
console.log(JSON.stringify({ agent: agentName, sessionId, model: args.model, thinking: args.thinking, stopReason, text: answer, ...(error ? { error } : {}), log: logPath ?? null }));
cleanup();
process.exit(stopReason === "end_turn" && !error ? 0 : 1);
