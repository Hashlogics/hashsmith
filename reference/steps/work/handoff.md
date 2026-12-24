## Hand off

1. **The note.** Pass the facts to CLI `handoff-note <KEY>…` as JSON on stdin, through a quoted
   heredoc (`reference/handoff-template.md` lists them): what changed, one verify step per
   criterion (`qa` runs these), the check results, screenshots for UI, what is left for the
   developer, the PR description, the commit message and the changelog line. It prints the `note`,
   the `commit_message` with every ticket key in its subject, and the `overall` result.
2. **Green, and the work is what the plan said:** `comment_on_task` with the `note` as it is, and
   `move_task` to `lists.review`. The plan's yes covers both.
   **Red, or the work went beyond the plan:** show what failed or what is different, and ask
   before posting and moving. Blocked checks do not stop it; name them as not verified.
3. **Tell the developer:** the changed files (`git status --short`), the result, the commit message
   in a code block, its `Changelog:` line, and what to do next: review, commit with that message,
   push and open a PR with the ticket key in its title (on the base branch: commit and push, no
   PR). The ticket moves to QA when the PR is merged.
