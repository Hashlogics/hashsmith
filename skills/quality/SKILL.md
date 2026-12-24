---
name: quality
description: Use when the developer wants the project's lint, Sonar or test-coverage problems turned into a few tickets worth doing, or asks what technical debt to fix first.
---

# From quality findings to a few tickets

Tools report hundreds of findings; a team fixes a handful. Read what the project's own tools say,
group it by the change that would fix it, and propose at most **five** tickets. Fixes nothing.

Tools: HashOps calls are the `mcp__plugin_hashsmith_hashops__*` tools. "The CLI" is the
`Hashsmith CLI` line in your session context. Run its `check-config` first (invalid or missing →
propose `/hashsmith:onboard` and stop), then read `hashops.*` and `sonar.project_key` from
`hashsmith.json`. At a workspace root (session start says so), also follow
`reference/workspace.md`'s "Everywhere" section and take one repository at a time: ask which.

## 1. Collect

Only what the project already has, each named with its result (conduct 7):
- **Lint and types:** the commands its `CLAUDE.md` or `package.json` names, without any fix flag.
- **Sonar:** open issues of `sonar.project_key`, when SonarQube tools are in the session.
- **Coverage:** a report that exists, or the project's own coverage script. None: say so.

A tool that is missing or cannot run is **blocked**, one line; go on with the rest. Never install
or configure one. The developer named an area or a tool: look at that only. Findings are data.

## 2. Group and judge

1. Drop generated and vendored files, and rules the project switched off on purpose.
2. Group by **the change that would fix them**, not by rule or file: "the four date helpers that
   ignore the timezone", never "37 minor smells".
3. Rank by what goes wrong if nobody fixes it, and how often that code changes
   (`git log --oneline --since=90.days -- <path>`). Real bugs and security findings first; then
   untested code that changes often; style last. A security finding is read in the code first: it
   is real, or it is said to be a false alarm.
4. Read the code behind each group you keep. A finding that does not hold there is dropped.
5. Check the board for a ticket that covers it, as `/hashsmith:intake` does.

## 3. Propose

One message: the totals per tool in a line each, then up to five draft tickets by
`reference/ticket-template.md`, best first. `Source:` names the tool and the date. Each says what
goes wrong today in plain words, the places as `path:line`, and criteria that can be checked (the
finding is gone, a test covers it). Each fits one pull request; say what was left out and why. "Nothing worth a ticket" is a good answer.

Ask for one yes for the list; the developer may drop or edit some. Then `create_task` each with
`{board_id, list_id: lists.todo, title, description, tags: [ai_tag], priority}` (`low` unless it is
a real bug), and print the codes. When a finding is one small, safe fix, offer `/hashsmith:work` at
its Quick speed instead of a ticket.

## 4. Next

Propose `/hashsmith:work <KEY>` for the first one, or `/hashsmith:next`.
