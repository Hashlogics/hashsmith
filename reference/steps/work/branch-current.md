## Branch

This project works on the checked-out branch: never switch. The plan names it (`tree.branch`).

1. CLI `tree`: the tree may hold the developer's other changes. Note `tree.files` now: they are not
   this ticket's, and the handoff leaves them out.
2. `git fetch origin`, then CLI `ticket-state <KEY>`. A ticket with an open PR (`pr-open`) or
   a branch of its own without one (`review`) belongs on that branch: when `tree.branch` is not it, ask the developer to switch to it (on
   a no, stop: never work it on another branch), and once on it, compare
   `git rev-parse <branch>` with `git rev-parse origin/<branch>`; if they differ, stop and ask the
   developer to bring the branch up to date.
3. Otherwise say once that sync follows the ticket through its key in the commit message: it
   reaches QA when that commit is on `origin/<base_branch>`.
