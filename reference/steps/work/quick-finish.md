## Finish

1. **Risk check:** CLI `save-patch --quick -- <path> …` with every file you changed, each quoted.
   When its `risk.careful` is true, stop: name the risky files, or the size, in one line, say the
   code is written and unstaged, and offer Careful. On a yes, run
   `steps work --speed careful --no-ticket` (without the flag when the developer names a HashOps
   ticket) and go on at its checks, with this change as the work. On a no, carry on here and say in the last message what was flagged.
2. **Checks:** run the project's own chain (its ship-check skill or the commands its `CLAUDE.md`
   names, else its `package.json` scripts), only the parts this change can affect when the chain
   can be split. Fix what this change broke, and name what failed before it. Show the result; a
   check that cannot run is blocked, never a pass.
3. **Tell the developer,** in a few lines: what changed, the files (marking any that already held
   their own edits), the check results, and the commit message in a code block, ready to paste: a
   conventional subject, then a short body. A ticket the developer named goes in the subject.

No handoff, no lessons, no next-step menu.
