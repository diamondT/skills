---
name: sendit
description: Complete a piece of work from start to end. Trigger when user says "send it" or "sendit".
---

# Send-It

Complete a piece of work end to end, usually fixing a bug or implementing a new feature.

1. what: identify the goal from the user's request or by reading a user provided ticket
2. plan your work
3. implement your plan in a worktree, starting from the appropriate branch. Complete the goal from the user's request
   with the smallest change that works. Fix the case that happened, not every case that could.
4. use `review-cycle` skill to review your changes
5. if all good, use `create-pr` skill to complete your work by opening a PR. use the ticket provided in (1) or no ticket
   if none provided. use the starting branch from (4) as the PR target.
