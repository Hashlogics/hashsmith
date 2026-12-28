# Handoff comment

Posted on the ticket when `work` moves it to Review (design §8). The CLI's `handoff-note <KEY>…`
writes it from facts on stdin, so every handoff has the same parts in the same order; the model
gives the facts, never the layout. The branch, the base, the Git section, the overall result and
the ticket keys come from git and `hashsmith.json`, not from the facts.

## The facts

One JSON object. Values are plain text (`reference/ticket-template.md`'s rules: no Markdown).

| Key | What |
| --- | --- |
| `changed` | `[{path, what}]`: each file, one line on what and why |
| `verify` | a list of steps, at least one per acceptance criterion, with the role to log in as and what to expect; `qa` runs these |
| `checks` | `[{check, result, evidence}]`, in `reference/verification-report.md`'s order; `result` is `pass`, `fail`, `blocked` or `pre-existing` |
| `screenshots` | optional, for UI tickets: local paths with the width; `qa` attaches its own to the ticket |
| `left` | optional: migrations to apply, env values to set, the developer's own files left out of the patch, follow-ups noted but not done |
| `pr` | `{title, body}`: two or three lines on what and why |
| `commit` | `{type, scope?, summary, body}`: `type` is a conventional commit type; the body is one to four lines for git log |
| `changelog` | the line below; in `off` mode, only when this change edits a changelog file |

It prints `note`, `commit_message`, `overall` (red when any check fails) and `blocked`, how many
checks could not run.

## What it looks like

```
Handoff (Hashsmith) — branch ai/ACME-12-leave-balance-card, at <short sha of the base>

What changed
- src/path/file.tsx — one line on what and why

How to verify
1. Log in as <role>, open <route>, <action> → expect <observable result>.

Screenshots
- ~/.hashsmith/projects/ACME/design/ACME-12/round-2-1440.png (desktop)

Verification: green, 1 blocked (not verified)
- unit tests — pass — 412 passed
- own review — pass — Criteria: 3/3 met
- Sonar, changed files — blocked — Sonar tools not installed

Left for the developer
- migrations to apply

Draft PR description
Leave balance card on the dashboard (ACME-12)
<two or three lines on what and why>
Closes ACME-12.

Commit message
feat: leave balance card on the dashboard (ACME-12)

<one to four lines: what changed and why, for git log>

Changelog: added under Unreleased — "You can now see your remaining leave days on the dashboard."

Git
<which branch the change is on, and what the developer does next>
```

**Commit message.** Every ticket key of the handoff ends its subject. The key is not decoration:
sync finds base-branch work only by it, and a PR's squash commit keeps it. A "Handoff updated"
comment always carries it again, rewritten to cover the whole change.

**Changelog line** (`reference/changelog.md`): `added under Unreleased — "<the line>"`, `skipped
(<reason: refactor, already under Unreleased, …>)`, or in `commits` mode `built by <generator>
from the commit message` ("the project's release tooling" when `changelog` prints no generator).
With changesets: `add a changeset with "<the line>"`, also under `left`. In `off` mode there is no line,
unless the change itself edits a changelog file by the project's own rule: then `added <the heading or
line> to <file> (the project's rule)`, so nobody thinks the entry is missing.
