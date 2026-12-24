## Branch

This project confirms every branch switch: the plan names the branch and what it is cut from, and
its yes is that confirmation. On a no to the branch, ask which one to use, or stay on the current
one: then never switch, and note `tree.files` as not this ticket's.

1. CLI `tree`. Not clean on this ticket's own branch: that is its own work, stay. Not clean
   elsewhere: do not switch, since the uncommitted change would follow you into this
   ticket's patch. The developer commits or sets aside their change first, or keeps this branch.
2. `git fetch origin`, then CLI `ticket-state <KEY>`:
   - **Its PR is still open** (`pr-open`): that PR's branch, so the PR updates.
     `git switch <branch>` when it is `local`, else `git switch -c <branch> origin/<branch>`. Then
     compare `git rev-parse <branch>` with `git rev-parse origin/<branch>`; if they differ, stop
     and ask the developer to bring the branch up to date (Hashsmith cannot pull).
   - **It has a branch but no PR** (`review`): its work is there. Stay on that branch, or switch to
     it the same way.
   - **Otherwise,** a QA bounce whose PR was merged included: a new branch. CLI
     `branch-name <KEY>…` gives its name (the ticket's title on stdin, through a quoted heredoc),
     then `git switch --no-track -c <branch> origin/<base_branch>`.
