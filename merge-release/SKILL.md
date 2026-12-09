---
name: merge-release
description: >
  Merge a `release/x.y.z` branch back into `next` via a Bitbucket PR. Use whenever the user
  says "merge release", "release back-merge", "fold release into next", or otherwise wants
  a release branch reintegrated into `next`.
---

# Merge release back into next

Merge a `release/x.y.z` branch into `next`.

## Step 1 — Identify the release branch

Fetch origin and list candidate release branches (both local and remote).

Filter to entries matching `release/x.y.z` (semantic version, three numeric parts). 

- **Exactly one match** → that is `RELEASE_BRANCH` (e.g. `release/1.4.0`). Continue.
- **Zero matches** → stop and ask
- **Multiple matches** → stop and ask, listing them:

Wait for the answer before continuing. Do not pick "the highest version" silently — the user may be back-merging an older maintenance release intentionally.

## Step 2 — Refresh `next` and `release`

Make sure `next` and `release` branches are both up to date. If dirty, stop and ask.

## Step 3 — Create the integration branch

Create a new branch from next called `merge-release`. If it already exists locally or on origin, **stop and ask**, don't silently overwrite.

## Step 4 — Merge

Perform the merge with the `--no-ff` flag and message "merge <RELEASE_BRANCH> into next". 

Resolve any conflicts. If after reading the history you genuinely cannot tell what the right resolution is, **stop and ask the user**, showing both versions and your understanding of each. Do not guess.

## Step 5 — Build and test

Build and test your branch according to each project's instructions (if any).

## Step 6 — Push and open the PR

use `create-pr-and-merge`, no ticket, target next, message "merge <RELEASE_BRANCH> into next"

## Step 9 — Local cleanup

Fast-forward next branch, cleanup the local branch and/or worktree.

## NOTE: bb in a worktree

if calling bb CLI in a worktree, you will need to pass the workspace (`-w`) and repo slug flags (`-r`)