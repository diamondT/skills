---
name: delegates
description: Gather a groups of delegates. Trigger when the user says "delegates".
---

# Delegates

Bring in delegates to help with the user's request. Use one strong model from each of the available providers, at high reasoning effort. If the user's instructions name council members, use those. Otherwise, launch the first delegate with the same model and effort as you, and then any additional delegates, using `local-acp-agent` within a wrapper subagent:

1. Routes: `local-acp-agent` supports the agents `copilot` and `pi`, preferred in that order. List the models of both (`--agent copilot --list`, `--agent pi --list`, in parallel). An agent whose list exits non-zero is left out.
2. Candidates: for each provider, in order of preference Claude Opus, Gemini 4 Neon and GPT Sol, take the latest flagship model offered by either agent. Avoid re-using the same model, e.g. if the first delegate is already an Opus 5.5, pick the next model in the list for the next delegate, etc. A model's routes are its copilot id (if listed) first, then its pi id(s) (`provider/id`).
3. Availability: a listed model may still be unusable (quota, auth). Probe each candidate's routes in order with `--agent <agent> --probe --models <id>` and keep the first that is available; if none is, try that provider's next-best model; if that fails too, the provider is left out. Probe providers in parallel, and never probe more than needed: each probe is a real request.
4. Launch one delegate per provider that has an available route, at high reasoning effort, with `--agent` and `--model` from that route. If no route is available, continue with the first delegate alone.

Availability is handled silently: anything that is not usable (an agent not installed, not logged in or not responding, a provider or model out of quota, unknown or failing) is simply left out of the list. Never fail or stop because of it.

If the user explicitly named a member that turns out to be unavailable, report that instead of substituting it. Otherwise, do not report availability.

If in T3 Code, use orchestrator_capabilities to resolve the models, then delegate_task to start one delegate per model in parallel. T3 tools are hidden, prefixed `t3-code-`, and must be searched for first.