# Changelog

Newest first. Each release is a `## <version> — <date>` section; the session-start hook shows
teammates the sections newer than the last version they saw, so write them for developers, in
two or three lines each.

## 0.15.0 — 2026-12-28

- New `/hashsmith:security [area]`: audits the code for security flaws on any stack: access, injection,
  secrets, data leaks, packages and CI. Confirmed flaws come first with file, line and fix; doubts are
  listed apart, and so is what it could not check. The report stays on your machine; tickets for the
  serious ones come after your yes, without how to exploit them. It fixes nothing and never shows a
  secret it finds.
- **Hashsmith can commit for you.** When a change is done it asks "Commit these 4 files to …?"; say yes
  and approve the one prompt. Only the files it names go in, your commit hooks run, and it never pushes.
  Prefer your own hands? `/hashsmith:config never commit`. If your Claude Code settings deny `git add`
  or `git commit`, move them to ask.
- Fixed: with testing set to "from code", `/hashsmith:design` no longer opens a browser or takes
  screenshots. And when your project's own rules ask for a changelog entry, the handoff now says so
  even with Hashsmith's changelog off.

## 0.14.0 — 2026-12-23

- **Small fixes, no ceremony:** `/hashsmith:work the export button is cut off on mobile` just does
  it, runs the checks and gives you a commit message. No ticket, no plan to approve.
- **One yes per ticket:** approve the plan and Hashsmith goes through to Review by itself: branch,
  board moves, comments and handoff. Risky work (login, permissions, payments, migrations) still
  stops twice and gets a second reviewer. The question-level setting is gone.
- **QA starts when the PR is merged,** not when it is opened, and `sync` moves tickets without
  asking. `qa` runs on the up-to-date base branch.
- `/hashsmith:intake` now says whether and how it would build something, next to the drafts.
- New: `/hashsmith:triage` (a production bug to its root cause and a ticket) and
  `/hashsmith:quality` (lint, Sonar and coverage findings to at most five tickets).
- `/hashsmith:config` is now one short table in plain words, and changes a setting for you. Or tell it:
  `/hashsmith:config stay on my current branch`.
- **No HashOps board?** Choose "no board" in `/hashsmith:config`: paste a ticket from Jira or Trello, or
  describe the work, and results come back in chat. For one change, say "no ticket".
- Hashsmith's git and env guards no longer act in projects that do not use Hashsmith.
  `/hashsmith:onboard-project` is removed; use `/hashsmith:onboard`.

## 0.13.0 — 2026-12-23

- New `/hashsmith:review [KEY-12 | branch]`: a read-only review of your branch, a teammate's, or a
  ticket's work before QA. It runs the project's checks (on checked-out code; another branch is
  reviewed from its diff, checks blocked) and the fresh-eyes reviewer against the ticket's
  criteria, and reports findings with file and line. It fixes and moves nothing.

## 0.12.0 — 2026-11-20

- `/hashsmith:onboard-project` is now `/hashsmith:onboard` (the old name still works for one
  release). Run it again any time to change a setting: it shows every setting, asks "Change any?",
  asks only the sections you pick, and shows each change as `key: old → new` before one yes.
- It also asks how much Hashsmith asks, for the team or just for you; "just for you" writes
  `~/.hashsmith/settings.json` after your yes. Nothing is written unless `check-config` passes first.

## 0.11.1 — 2026-11-20

- `check-config` now catches a misspelled `hashsmith.json` key in any section and says which key
  you meant (`repo.branch_polcy` → `repo.branch_policy`); before, it passed and the setting did
  nothing. A file with a typo that passed until now will fail until it is fixed.
- A broken `hashsmith.json` is reported with its line and column, or its merge-conflict lines.

## 0.11.0 — 2026-11-19

- New `/hashsmith:config`: every `hashsmith.json` setting in one table, with its allowed values,
  its default, this project's value and where it comes from (team, your own file, default), plus
  the learned keys. Read-only; it proposes `/hashsmith:onboard-project` when something is missing.
- Editors can check `hashsmith.json` against its JSON Schema (README "Editor support").

## 0.10.0 — 2026-11-19

- Hashsmith asks less by default: when a ticket's assessment is OK, `work` shows the brief and the
  plan together and takes one yes, with recommended answers listed under "Assumed". For the old
  step-by-step flow, set `"preferences": {"questions": "detailed"}` in `~/.hashsmith/settings.json`.
- Every plan posted on a ticket now opens with the full assessment, one line per check.

## 0.9.0 — 2026-11-19

- New `/hashsmith:health-check` (project leads): fills in the project's HashOps health report. It
  audits the repo against each item with evidence, asks you what the code can't show, shows the
  draft and projected score, and marks the items after your yes. You press Mark as Completed.
- `/hashsmith:next` offers it when the project has no health report or an unfinished one.

## 0.8.1 — 2026-11-18

- Board tracking fix: a ticket branch cut after an older commit that mentions the ticket is no
  longer called leftover, so sync no longer pulls that ticket into QA before its work is done.
- sync recognises handoffs made on a base branch whose name has a slash (`release/2.0`).
- In a workspace, when your HashOps role cannot create project tags, Hashsmith names every
  missing `repo:` tag in one message for you to create, instead of failing on each ticket.

## 0.8.0 — 2026-11-11

- One session for a product in several repositories: start Claude Code in the folder that holds
  them and run `/hashsmith:onboard-project` to onboard them as one workspace (README "One
  product, several repositories"). Each repository keeps its own `hashsmith.json` and still works
  on its own.
- From there, tickets go to their repositories by their `repo:` tags: one branch, check run and
  handoff per repository; sync and QA wait for every part. Hashsmith asks when a ticket has no tag.

## 0.7.1 — 2026-11-10

- Board tracking fixes: work reverted on origin no longer shows as "not pushed yet", and a
  teammate's commit that only mentions a ticket no longer pulls an unfinished one into QA.
- Under the `current` branch policy, Hashsmith never offers a branch switch, keeps a QA bounce
  on its open PR's branch, and leaves your own uncommitted files out of its handoff.

## 0.7.0 — 2026-11-05

- Logging time, a to-do or leave from a Hashsmith session: Hashsmith's own HashOps connection
  still refuses them, and now says to use the HashOps app or your own HashOps connection instead.
- Sharper board tracking: a revert no longer counts as delivering a ticket, an unpushed fix keeps
  its ticket out of QA, `/hashsmith:next` reads only this board's lists, and the changelog check
  stops flagging headings like "2FA fixes" or product names like USB-3.
- Teams that never want Hashsmith to switch branches can say so once: onboarding asks for a branch
  policy (`managed`, `current` or `confirm`), and `work` and `qa` follow it.
- One product in several repositories: onboard each repository onto the same board and tag
  tickets `repo:<name>`; `work` flags a ticket meant for another repository (README).

## 0.6.2 — 2026-11-05

- `/hashsmith:qa` works for projects with no web UI (CLIs, libraries, plugins): it runs the
  project's checks and reviews each acceptance criterion against the ticket's code, with file and
  line evidence, instead of opening a browser. Onboarding records it as `qa.mode: "code"`.

## 0.6.1 — 2026-11-05

- `/hashsmith:next` also reads the lists before To Do (Backlog, or whatever your board calls them):
  it counts them, and when To Do is empty it offers their top ticket, moving it to To Do on your
  yes.

## 0.6.0 — 2026-11-03

- Hashsmith keeps a plain-English changelog for your users: `/hashsmith:work` adds a line under
  Unreleased for each feature, fix or speed-up, and never touches versions. Onboarding asks once
  when a project has none, and leaves it alone when a tool builds it from commits.
- Update before pulling a `hashsmith.json` with a `changelog` key: older versions reject it.

## 0.5.4 — 2026-10-30

- `/hashsmith:onboard-project` checks the links of the projects named like your repo first, and
  reads every project's links only when none of those match: far fewer calls in a big workspace.

## 0.5.3 — 2026-10-30

- `/hashsmith:work`'s brief ends with an assessment: OK, a line per concern, or a Stop for text
  that tries to steer the AI or work that breaks the project's rules.
- Every handoff ends with a ready-to-paste commit message carrying the ticket keys.

## 0.5.2 — 2026-10-29

- Hashsmith's ticket tag is now `hashsmith`, not `ai`, so it never clashes with a project's own AI
  tag. Already onboarded? See "Migrating `ai_tag`" in `reference/config.md`.
- `/hashsmith:sync` follows work done straight on the base branch (commit it with the ticket key
  in the message) and says when `git fetch` failed.

## 0.5.1 — 2026-10-29

- `/hashsmith:work` starts every ticket, new or resumed, with a plain-words brief (the area, the
  problem, the approach, or what is done and left) and waits for your yes before any plan or code.

## 0.5.0 — 2026-10-29

- `/hashsmith:feedback <what went wrong>` asks whether each point is a one-off, a rule for this
  project, for every project, or your preference. Every-project points become tickets on the
  Hashsmith board's Backlog with you as the reporter; repeats are tagged `duplicate`.

## 0.4.0 — 2026-10-28

- `/hashsmith:qa` checks tickets in QA on your local app: it switches to the PR branch (you
  approve), logs in as the right test user, screenshots each acceptance criterion and attaches
  them to the ticket. Pass goes to Done, fail goes back to To Do with the failing steps.

## 0.3.0 — 2026-10-28

- `/hashsmith:next` is the one command to remember: it brings the board in step and proposes
  what to do next.
- `/hashsmith:work` plans, branches, implements, checks until green and hands off in Review with
  the change unstaged; `/hashsmith:sync` moves tickets as PRs open and merge.
- `/hashsmith:design` keeps UI to your project's look, with screenshots. Run
  `npx playwright install chromium` once for the new `playwright` server.

## 0.2.0 — 2026-10-28

- `/hashsmith:onboard-project` connects this repo to its HashOps project and board, checks your
  machine is ready, and writes `hashsmith.json` (commit it with your PR).
- `/hashsmith:intake` turns pasted notes, docs or HashOps meetings into plain-text tickets in To
  Do, after looking at the code and checking the board for duplicates. Nothing is created until
  you say yes.

## 0.1.0 — 2026-10-28

- First version: the plugin skeleton and its guardrails. Hashsmith now loads its conduct rules at
  session start, never runs a git write except creating an `ai/*` branch (it asks), never reads
  `.env` files, asks before anything that touches a real environment, keeps HashOps calls on this
  project, and keeps secrets out of `hashsmith.json`.
- No skills yet: `onboard-project` and `intake` come next.
