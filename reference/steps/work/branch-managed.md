## Branch

"Another branch" means one that is neither the base nor the ticket's `ai/*` branch.

1. CLI `tree`. Not clean on this ticket's own branch: that is its own work, stay. Not clean
   elsewhere: do not switch, since the uncommitted change would follow you into this
   ticket's patch. If `tree.branch` is an `ai/*` branch whose ticket is in Review, offer: commit
   that batch first, or this ticket joins that branch's group. On any other branch, the developer
   commits or sets aside their change first.
2. `git fetch origin`, then CLI `ticket-state <KEY>`:
   - **Its PR is still open** (`pr-open`): keep working on that PR's branch, so the PR updates.
     `git switch <branch>` when it is `local`, else `git switch -c <branch> origin/<branch>`. Then
     compare `git rev-parse <branch>` with `git rev-parse origin/<branch>`; if they differ, stop
     and ask the developer to bring the branch up to date (Hashsmith cannot pull).
   - **It has a branch but no PR** (`review`): its work is there. Stay on that branch, or switch to
     it the same way.
   - **The developer asks to stay on the base branch:** no switch. The tree may hold their other
     changes; it is their call. Say once that sync then follows the ticket only through its key in
     the commit message.
   - **Otherwise,** a QA bounce whose PR was merged included: a new branch. CLI
     `branch-name <KEY>…` gives its name (the ticket's title on stdin, through a quoted heredoc),
     then `git switch --no-track -c <branch> origin/<base_branch>` (`--no-track`, so a push never
     targets the base branch).

The developer approves the switch prompt; that is the only one.
