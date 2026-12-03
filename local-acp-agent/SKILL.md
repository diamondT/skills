---
name: local-acp-agent
description: >
  Run a task with a local coding agent (pi or GitHub Copilot) over ACP (Agent Client Protocol) for an
  explicit model and thinking level, using the bundled Bun ACP client. Use when a prompt should be
  executed by pi or Copilot.
---

# Run a task with a local agent over ACP

`scripts/acp-run.ts` is a small ACP client. It starts the agent's ACP server, opens or resumes a session, sets the model and thinking level through ACP, sends one prompt, and returns the agent's answer. Every exchange goes over ACP JSON-RPC on stdio; the agent's own CLI flags are never used.

| `--agent` | ACP server (default command) | Command override env |
|---|---|---|
| `pi` | pi ACP adapter `bunx pi-acp` (drives `pi --mode rpc`) | `PI_ACP_CMD` |
| `copilot` | GitHub Copilot CLI, native ACP: `bunx @github/copilot --acp` | `COPILOT_ACP_CMD` |

The caller decides what to ask the agent: the prompt, the working directory, and how to judge the answer. This skill does not shape the task.

## Requirements

- `bun` on PATH.
- The agent command comes from the table above. Set its env override to change it (for example `PI_ACP_CMD="bunx pi-acp@0.0.34"` to pin a version, or `COPILOT_ACP_CMD="copilot --acp"` to use an installed binary). The value is split on whitespace into argv.
- pi: installed and logged in to its providers.
- copilot: logged in (run `copilot` and `/login` once, or set `COPILOT_GITHUB_TOKEN` / `GH_TOKEN`). An auth failure exits 2.

## Choose model and thinking level

Always pass `--agent`, `--model` and `--thinking` explicitly; never rely on the agent's configured defaults. If the caller did not name them, list what the agent offers and ask:

```bash
bun <skill-dir>/scripts/acp-run.ts --agent <pi|copilot> --list --cwd <project>
```

This prints `{ agent, agentInfo, models: [...], thinking: [...] }`. Model ids are agent-specific: `provider/id` for pi (as pi-acp reports them), plain ids such as `claude-opus-5.5` for copilot. Thinking levels are pi's session modes, or Copilot's reasoning-effort option (`low` … `max`, as far as the model supports).

## Check availability

`--list` shows what an agent offers, not what will answer: a listed model can be out of quota, unauthenticated or rate-limited. Copilot reports such errors as ordinary reply text; pi-acp ends the turn with no text. To know what actually works, probe:

```bash
bun <skill-dir>/scripts/acp-run.ts --agent <pi|copilot> --probe --models <id>[,<id>...]
```

Each model gets a fresh session at its lowest thinking level and the prompt `Reply with exactly: OK`; it is available only if it answers OK. Without `--models` every listed model is probed. Without `--cwd` probes run in a throwaway temp directory. `--timeout` is per model (default 60s). stdout is one JSON line:

```json
{"agent":"copilot","probes":[{"model":"…","available":true},{"model":"…","available":false,"reason":"Error: You have exceeded your monthly quota …"}]}
```

Exit 0 if any model is available, 1 if none, 2 on setup failure. Each probe is a real request (on Copilot, a premium request times the model's multiplier), so probe only the models you are about to use.

## Run

Put anything longer than one line in a file. The agent shares no context with this conversation, so the prompt must be self-contained.

```bash
bun <skill-dir>/scripts/acp-run.ts \
  --agent <pi|copilot> \
  --model <id> \
  --thinking <level> \
  --cwd <absolute project path> \
  --prompt-file <scratchpad>/<agent>-prompt.md \
  --log <scratchpad>/<agent>-<name>.ndjson
```

| Flag | Meaning |
|---|---|
| `--agent` | `pi` or `copilot`, required |
| `--model` | model id, required, validated against the session's model list |
| `--thinking` | thinking level (pi: ACP session mode; copilot: reasoning-effort config option), required, validated |
| `--cwd` | session working directory (default: current) |
| `--prompt-file` / `--prompt` | the prompt text |
| `--session <id>` | resume an existing session (`session/load`) and send a follow-up |
| `--log <file>` | NDJSON transcript of every ACP message (tool calls, diffs, updates) |
| `--timeout <s>` | send `session/cancel` after s seconds (with `--probe`: per model, default 60) |
| `--probe` / `--models <id,...>` | check which models actually answer instead of running a prompt (see above) |
| `--permissions <allow\|reject>` | answer to ACP permission requests (default: `reject` for pi, `allow` for copilot); `--approve-permissions` is a deprecated alias for `allow` |

Agent turns are long. Run the command in the background and let its completion notify you rather than polling or blocking on it.

## Read the result

stdout ends with one JSON line:

```json
{"agent":"…","sessionId":"…","model":"…","thinking":"…","stopReason":"end_turn","text":"<the agent's final answer>","log":"…"}
```

| Exit | Meaning |
|---|---|
| 0 | turn finished (`end_turn`) with a non-empty reply |
| 1 | turn ended otherwise (`cancelled`, `max_tokens`, `refusal`, …; `stopReason` says which), or ended with an empty reply, which usually means a provider error such as quota or auth (the JSON then has an `error` field) |
| 2 | setup failure: unknown model or thinking level (stderr lists valid values), agent not installed or not responding within 120s, auth required, protocol error |

`text` is the agent's reply only. To see what the agent actually did (files edited, commands run), read the `--log` NDJSON: `session/update` entries with `tool_call` and `tool_call_update`.

## Follow-ups

Pass the returned `sessionId` back with `--session <id>` (with the same `--agent`, and `--model` and `--thinking` again) to continue the same conversation. The session is a normal pi or Copilot session, so it can also be resumed in that agent's TUI.

## Safety

Neither agent routes file or terminal access through ACP client capabilities: each reads, writes and runs commands locally with its own tools, in `--cwd`.

- pi: the few permission requests pi-acp sends are rejected unless `--permissions allow` is given.
- copilot: edits and shell commands go through ACP permission requests, which are approved by default. Pass `--permissions reject` for a read-only, answer-only run.

The prompt is therefore the main boundary on what the agent does: state there what it must not touch (commits, pushes, files outside scope).
