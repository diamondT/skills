---
name: delegates
description: Gather a groups of delegates. Trigger when the user says "delegates".
---

# Delegates

Bring in delegates to help with the user's request. Use one strong model from each of the available providers, at high reasoning effort. If the user's instructions name council members, use those. Otherwise, launch the first delegate with the same model and effort as you, and then any additional delegates, using `local-agent-pi` within a wrapper subagent: get a list of available models from pi and pick the latest flagship model from each provider, in order of preference: Claude Opus, Gemini 4 Neon and GPT Sol. Avoid re-using the same model, e.g. if the first delegate is already an Opus 5.5, pick the next model in the list for the next delegate, etc. 

If you cannot reach the desired number of providers, or if a named member is unavailable, report it instead of substituting.

If in T3 Code, use orchestrator_capabilities to resolve the models, then delegate_task to start one delegate per model in parallel. T3 tools are hidden, prefixed `t3-code-`, and must be searched for first.