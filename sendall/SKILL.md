---
name: sendall
description: Complete a set of tasks from start to end. Trigger when user says "send all".
---

# Send-All

You have been provided a spec/milestone. This spec should have tickets associated with it, describing how to implement the spec.

The goal is the entire spec implemented on a single **integration branch**, each ticket on its own commit. Keep the history linear, no merge commits, rebase when necessary (e.g. parallel tasks).

The tickets are not a list of steps. They are a **task graph** with blocking relationships between them. This means there is always a **frontier** of tickets which are ready to be grabbed.

## Steps

1. Read the spec and tickets to understand the task graph.
2. Create the integration branch.
3. `sendit` for each ticket but do not review or create the PR (we will do that once for the entire spec)
4. work in parallel, at the capacity the graph allows or however instructed by the user
5. once all tickets are complete, `review-cycle` the integration branch using Opus and Neon review delegates (or whatever the user said)
6. not all work ends up to a PR. ask the user. if a PR is requested, then use `create-pr` to complete your work.
7. cleanup: delete implentor workress, local branches that are not needed anymore, leftover files from testing, etc.
