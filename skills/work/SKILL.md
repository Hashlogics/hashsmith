---
name: work
description: Use when the developer wants Hashsmith to make a code change - a small fix described in their own words, HashOps tickets (by key, or the next ones in To Do), or a change to a ticket it already handed off.
---

# Make a change

Take a small fix, or tickets from To Do to Review. The change stays unstaged for
the developer to review; Hashsmith commits it only when they say so, and never pushes.

Tools: HashOps calls are the `mcp__plugin_hashsmith_hashops__*` tools. "The CLI" is the
`Hashsmith CLI` line in your session context; `reference/…` files are in the plugin folder that
holds its `scripts/`.

## 1. Pick the speed

| Speed | For | What it is |
| --- | --- | --- |
| **Quick** | a small fix in the developer's own words, no ticket | code, checks, commit message; no plan to approve, no board |
| **Normal** | tickets, or a bigger change in the developer's words | one plan, one yes, then through to Review |
| **Careful** | login, permissions, payments, secrets, database migrations, or a large change | the ticket is judged before any plan; parallel research and a second reviewer |

- The developer's own word wins ("quick", "careful", `--speed …`), with a ticket too.
- Else free text with no ticket key is **Quick**, unless it is clearly not a small fix: then say
  so in one line and offer `/hashsmith:intake` for a ticket, or Normal without one.
- Else ticket keys, or nothing at all, is **Normal**. The steps say when to move up to Careful.
- Name the speed in your first line ("Quick: …"), so the developer can change it.

**Without a ticket** ("no ticket", another tracker's key, or a bigger change in their own words): add
`--no-ticket` to `steps`. Its steps touch no board and finish in chat. With the board off
(`check-config` prints `board: "off"`), `steps` picks them by itself.

## 2. Get the steps

1. CLI `check-config`. Invalid or missing: propose `/hashsmith:onboard` and stop.
2. CLI `steps work --speed <speed> [--no-ticket]`. It reads this project's settings and prints the steps that
   apply, and only those, as text.
3. **Follow them in order.** They are the whole flow: add no steps from memory, and do not open
   the files they came from. At a workspace root they include the workspace rules.

When the speed changes, run `steps` again and go on at the step you had reached.
