## Branch

1. CLI `tree`. On the base branch and clean: cut a new one. On an `ai/*` branch or a branch of the
   developer's own that this change belongs to, stay. Not clean, and the changes are not this
   work's: do not switch, since they would follow you; the developer commits or sets them aside
   first, or says to work here.
2. A new branch: `git fetch origin`, then CLI `branch-name --no-ticket [<KEY>…]` gives its name (a
   short title on stdin, through a quoted heredoc; a key only when the developer named one), then
   `git switch --no-track -c <branch> origin/<base_branch>`. The developer approves that prompt.
