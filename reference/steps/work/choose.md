## Choose the tickets

1. Named tickets: take them. None named: list candidates, **QA bounces first** (tickets back in To
   Do whose last comment is a QA failure), then To Do by priority. `list_tasks` with the To Do list
   name and `limit: 60` returns tickets by last update, not priority: sort them yourself, and say
   when the list was cut at 60. Show code, title, priority and size, and ask which to take. Group
   only tickets that touch the same area and would be reviewed together; a group shares one branch
   and one handoff.
2. Run CLI `tree` and `ticket-state <KEY>…`; its `ai/*` branches are `branch` and every
   `branches[].branch`.

**A change to a ticket in Review** (already handed off) is planned like any other: the plan covers
the change only, and the Branch step keeps it on the ticket's own branch.

**Resuming.** A ticket is a resume when it is in `lists.in_progress` and has a "Plan (Hashsmith)"
comment.
- **On one of its branches** (`tree.branch`): read it as in Plan, `git fetch origin`, compare its
  plan with `git diff $(git merge-base HEAD origin/<base_branch>)` plus the untracked files, so
  committed work counts as done, and say what is done and what is left. The plan already had its
  yes: go on at Implement for what is left, or at Check when nothing is. No new plan, no new
  branch, no board update.
- **Not on one of them:** never plan it again or cut a second branch. With a clean tree, offer
  `git switch <branch>` to its branch (ask which when there are several), then resume. Under
  branch policy `current`, never offer it: ask the developer to switch; on a no, stop.
- **No `ai/*` branch, and the plan names another branch:** never switch. On that branch, resume
  (on the base branch, the commits `ticket-state` lists under `base` count as done too); on any
  other, ask the developer to switch to it.
