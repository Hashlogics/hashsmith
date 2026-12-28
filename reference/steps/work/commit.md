## Commit, when the developer says so

Never commit on your own, and never take the plan's yes for it: a commit needs the developer's word,
now ("commit it") or in the request ("fix it and commit"). The message that shows the result ends
with one question naming the number of files and the branch: "Commit these 4 files to
ai/ACME-12-export-button?" With a red check, say so instead and do not offer.

On a yes:
1. CLI `commit-command -- <path>…` with this change's files only, each quoted, and the commit message
   you showed on stdin, through a quoted heredoc. A file that also holds the developer's own edits
   goes in only when they said so. It commits nothing: it prints the `command`, the `branch` and any
   `secrets` (places that look like a live key: stop, show file and line, and ask).
2. Run the `command` exactly as printed. Claude Code's prompt shows it: that is the only other yes.
   An `error`, or a no at the prompt: leave the change as it is; the developer commits it with the
   message above. Never try another way.
3. A project hook refused the commit: nothing was committed. Show why, fix it when this change caused
   it, and offer again. Never skip a hook.
4. Say the commit's short sha. Pushing and the pull request are the developer's.

A later change is a new commit, never a rewrite of the last one.
