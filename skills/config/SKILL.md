---
name: config
description: Use when the developer asks how to customize Hashsmith or change how it works here (branches, QA, changelog, no board), which hashsmith.json settings exist or what this project uses, or runs /hashsmith:config.
---

# See and change the settings

Show what the developer can change, in one short table, and change it for them. They should never
need to know a key's name or open `hashsmith.json`.

"The CLI" is the `Hashsmith CLI` line in your session context. At a workspace root, run it with
`--repo <name>` for the repository the developer means (one question when they did not say).

## 1. What did they ask?

- **Nothing** (`/hashsmith:config`): §2.
- **A wish, in their own words** ("stay on my branch", "we use Jira", "stop writing the
  changelog"): find the setting that does it and go to §3. When no setting does, say so in one line
  and give what does, from "Not a setting".
- **"all"**, a key's name, or what a key means: CLI `config-help`; answer from its rows. For "all",
  one table: key, value (ids cut to 8 characters), what it does. "schema", or help while editing the
  file: show `node "<CLI>" config-help --schema > ~/.hashsmith/hashsmith.schema.json` with the CLI's
  real path; the README's "Editor support" says the rest.

## 2. Show, then ask once

1. Run CLI `config-show` and show its text **exactly as printed**: no extra columns, keys, ids or
   explanation. When it says the project is not set up, propose `/hashsmith:onboard` and stop.
2. Add one line: "For one task only, just say it: *quick*, *careful* or *no ticket*."
3. Ask one question, "What would you like to change?", with these choices: **Nothing, looks good**
   (first), **Branches**, **Tickets**, **Testing, changelog or tools**. When the table lists
   something under "Needs fixing", fixing it is the first choice instead.

Nothing: stop there, with no further text.

## 3. Change it

1. Ask only for what they picked, all in one question message: each setting's `choices` from CLI
   `config-help`, in those plain words, the current one marked. A free value (a branch, a URL, a
   file name) is typed; recommend what the repository shows (`reference/config.md`, "How each core
   key is looked up again"). Skip this when their words already say the answer.
2. Build the new file (only those keys change) and pass it to CLI `check-config --stdin` through a
   quoted heredoc. Not ok: fix the value, or ask again. Content that fails is never written.
3. **Their choice is the yes:** write `hashsmith.json`, then say in two lines what will be different
   from now on, in plain words, and that the file is unstaged: once they commit it, everyone on the
   project gets it.

**Tickets, off to on:** needs the HashOps project and board; when the file has no `hashops` block,
run `/hashsmith:onboard` for it. **On to off:** keep the `hashops` block, so it can be turned back
on, and say that this is for the whole team: tickets on the board stop moving by themselves. For one
developer or one change, "no ticket" does it without a setting.

## Not a setting

| They want | It is |
| --- | --- |
| a faster or more thorough run, this time | a word in the request: "quick", "careful" |
| no ticket for this change | "no ticket" in the request |
| tickets without Hashsmith's opinion | "just make the tickets", to `/hashsmith:intake` |
| code written a certain way, or a check always run | a rule in the project's `CLAUDE.md`: offer to draft it |
| something Hashsmith cannot do | `/hashsmith:feedback` |
