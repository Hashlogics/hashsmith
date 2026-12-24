## Changes after the handoff

When the developer asks for changes in the same session, make them, run Check again, and post a
short "Handoff updated" comment with what changed, the new verification lines and the commit
message, rewritten to cover the whole change. Their request is the yes for it. Show that commit
message in a code block too, and rewrite this change's changelog line. The ticket stays in Review.

## Lessons

Only when the developer corrected something during the session, offer once, at the handoff, to
record it (conduct 11): a rule for this project's `CLAUDE.md`, or one for every project, which
goes to `/hashsmith:feedback`. Add a `learned` key to `hashsmith.json` only under the rules in
`reference/config.md`, say so in one line, and run `check-config` after writing.
