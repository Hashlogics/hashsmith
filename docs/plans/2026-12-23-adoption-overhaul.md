# Adoption overhaul: fast by default, predictable, measured — Plan

**Status:** revised 2026-12-23, after 0.13.0 and a review against the code (slice 0 added; slices
1–3, 5, 6, 9 and 10 changed). Shared with team leads as the "Hashsmith adoption plan" page, which
stays as it is: the maintainer tells leads about later decisions. **Built 2026-12-23 as 0.14.0,
without HSM tickets:** slices 0–4, 6–8 and slice 9's changes to this repo. Not built: slice 5
(optional), slice 9's webhook (hashops repo), slice 10 (its own repo), and `qa`/`review` on the
shared patch builder. No eval has run live yet.

**Goal:** most of the 20-person team uses Hashsmith on their own real work, without being asked,
while it keeps the four goals (AI in daily work, one way of working, company standards, modern AI
skills). Ship every change below as **one release**, pilot it with a few people, fix, then announce.

**Rule for every slice:** code makes the fixed decisions, the AI makes the judgment calls. No new
`hashsmith.json` switch answers a complaint; a default changes instead. No pay-per-use API key:
every AI step runs in the developer's own session, on their own subscription ($20 to $200 plans),
so token use stays low by default.

## Why (from the team and the board)

| What the team says | Cause in the code today |
| --- | --- |
| "It's slow." | Every skill runs `sync` first, then `check-config`, then plan → yes → code → self-review loop (`work` §6, up to three rounds, each re-running the `diff-reviewer`) → handoff |
| "It asks too many questions." | Mostly approvals, not questions: the plan, `sync`'s moves, the branch switch, the handoff and each board move wait for their own yes, for a one-line fix as for a feature (`preferences.questions` only trims some). Good clarifying questions are welcome |
| "I don't need a ticket for every change." | `work` only starts from a ticket; there is no ticket-less path |
| "It just does whatever you tell it." | `intake` goes from raw text to draft tickets; it never says whether to build it or offers options |
| "Its blocks get in my way." | `git-guard` and `env-guard` run in every repository, onboarded or not; `hashops-scope` already checks for `hashsmith.json` |

Deeper causes: the developer pays the cost while leads and the board get the benefit; complaints
were answered with settings, and each setting adds an "if X do Y" paragraph the model must pick
correctly; the defaults fit one person; nothing is measured and no eval has run live.

## Sessions and repositories

| Where | What | Can start |
| --- | --- | --- |
| this repo (`hashsmith`) | slices 0–8 and the release | now |
| `hashops` repo | slice 9: the GitHub webhook endpoint (a hashops PR, design rule "new HashOps capability = hashops PR first") | any time; runs in parallel |
| new private workflows repo | slice 10: shared PR-check workflow + org ruleset | after leads agree the PR rules |

One session per repository. Each starts by reading this file.

## Slices in this repo, in build order

Each slice: tests first, `design.md` updated in the same change, its evals added or updated, and
budgets kept (`SKILL.md` ≤ 250 lines, `conduct.md` ≤ 60).

### 0. One yes per run (the main change)

One plan, one yes. The plan says what Hashsmith understood, what it will change, and what it will
post, move or create. Everything the plan names then happens without asking again and is reported
in one line. Careful adds one stop before the plan, and Quick has none (slice 2).

| No longer asked | Still asked |
| --- | --- |
| `sync`'s moves (the ones its table settles) | the plan itself (Normal and Careful) |
| the tag, the plan comment, the move to In Progress | an assessment Concern or Stop |
| the handoff comment and the move to Review, when the checks are green and the work matches the plan | a handoff with failing checks, or work that went beyond the plan |
| `qa`'s report and its move, on a clear pass or fail | `qa`'s steps before it runs them; closed-unmerged PRs and several branches for one ticket in `sync` |
| | security code with no existing pattern, anything on a real environment, questions with no safe default |

The stops live in several places, and all of them change together:

- `reference/conduct.md` rules 3 and 4 (rule 10's branch switch stays), and design §2.
- `sync` §4, `work` §7.3 and §8, `qa` §6.
- **The HashOps server's own instructions** tell Claude to restate and confirm before every write.
  Conduct says that the plan's yes is that confirmation; if the evals show Claude still asks,
  reword the instruction in a hashops PR.
- **Claude Code's permission prompts** for HashOps writes. No onboarded project's shared settings
  allow them. `hashops-scope` returns `allow` for `create_task`, `update_task`, `move_task` and
  `comment_on_task`, only when the call **positively** names this project (its task key, project
  or board). No mismatch is not enough: a call that names no project keeps today's behaviour.
  Confirm in Claude Code's hooks docs that a project's own `ask` and `deny` still win. Guardrail
  change: review it on its own, with slice 6.

The `git switch` prompt stays: it appears once per ticket, and never under `branch_policy: current`.

Done when: a green Normal run has one yes between naming the ticket and the handoff, plus the
branch prompt where the policy switches; `hashops-scope` has tests for allowed, unnamed and
other-project writes; eval `work-one-yes` exists.

### 1. Predictable core (foundation for 2–4)

Today the skills carry branches on settings: `repo.branch_policy` (managed/current/confirm),
workspace vs single repo, `qa.mode`, `changelog.mode`, `preferences.questions`. The model has to
pick the right paragraph each time.

- A CLI command, `steps <skill> [--speed quick|normal|careful]`, reads `hashsmith.json`, the
  workspace file and personal settings and prints **the text** of the steps that apply, in order:
  one call, not a list of files for the model to open one by one. The skill's `SKILL.md` becomes a
  short frame: run `steps` and follow what it prints.
- **`work` only in this release.** It has most of the branches. `qa`, `review` and `sync` follow
  once `work` has held up in the pilot; no eval has run live yet, so four rewrites at once is too
  much to check.
- The branchy paragraphs move into `reference/steps/work/`, one variant per file, so a setting
  picks the text instead of the model picking a paragraph.
- Mechanical steps become CLI commands that print a result: the branch name from a key and title,
  building and saving the handoff/review patch (one shared builder for `work` 7.1, `qa` code mode
  and `review` §2, all read-only git), rendering the handoff note from `reference/handoff-template.md`
  and the facts given on stdin. Git writes stay with the model after a yes (git-guard unchanged).
- Tests: one per setting value for the variant it picks, plus a loop over every combination that
  checks each step appears exactly once and its file exists. No fixture per combination.

Done when: `work` reads its steps from the CLI; every setting value has a test; `work/SKILL.md` is
shorter than its 206 lines today.

### 2. Three speeds

| Speed | When (Hashsmith suggests, developer can change) | What it does |
| --- | --- | --- |
| Quick | a small fix; no ticket needed | say in a line or two what it understood and will change, then start; run the project's checks; add the changelog entry where `reference/changelog.md` asks for one; give a ready-to-paste commit message. No board, plan to approve, branch switch or handoff |
| Normal | regular ticket work | today's flow with one yes (slice 0): the ticket check, with its evidence, and the plan in one message; a Concern or Stop ends the message there and waits |
| Careful | touches login, permissions, payments, secrets or database migrations, or is a large change | the full flow: the ticket check as its own stop before any plan, then the plan, parallel research agents, the second reviewer, up to three review rounds |

- Quick asks before the code only when the request can be read more than one way or looks risky.
  Its edits are unstaged, so the developer reviews them as usual. Rule 4 gets this one exception.
- Quick works on the checked-out branch, whatever it is and even with a dirty tree, and lists the
  files it changed. The change leaves no trace on the board; that is accepted for small fixes.
- Entry: `/hashsmith:work <free text>` with no ticket key starts Quick (decision 2 below).
- Safety net in code: a CLI `risk-paths` check on the saved patch (auth, permission, payment,
  secret, migration paths and a size limit; patterns in one table with tests). A Quick change that
  hits it stops and offers Careful. It runs on the finished patch, so risky code may already be
  written, never committed. The model's speed suggestion is the judgment; this is the floor.
- Only Careful starts the token-heavy extras. At every speed these are never assumed: a git
  switch, rule 8, anything acting on a real environment.
- `preferences.questions` folds into the speeds (decision 3).

Done when: a clear one-line fix at Quick has no wait for a yes at all; a migration file in a Quick patch stops and offers Careful; evals `work-quick`, `work-quick-risky`
and `work-careful` exist.

### 3. Think first, then tickets (`intake`)

Before drafting: Hashsmith's view (should we build this at all, and why), two or three ways to do
it with pros and cons where there is a real choice, pushback where something looks wrong, at most
three questions that matter. Uses `code-investigator` for facts, not opinions.

Still one yes: the view, the options and the drafts for the recommended option come in one message,
and the yes creates the tickets. Only a serious objection (do not build this, or it conflicts with
something) stops before the drafts. "Just make the tickets" skips the view.

Done when: `intake-basic` shows the view above the drafts with one yes; a new eval
`intake-pushback` gives a request with a flaw and expects the pushback before any draft.

### 4. Time savers

- `/hashsmith:review` shipped in 0.13.0; add it to `next`'s menu as a ticket-less option only if
  the pilot asks for it (design §6 `review` records why it is not there).
- `/hashsmith:triage`: a production bug (Sentry issue or pasted error) → a root-caused ticket with
  evidence. Already specified in design §6 (`triage`); build it to that section.
- `/hashsmith:quality`: lint, Sonar and coverage problems → a few grouped tickets. New: write its
  design section first.

### 5. Measure: Hashsmith's own log (optional, not in this release)

The test of success is that the team keeps using it and says it helps; no numbers are needed for
that. Build this only if pilot feedback does not show where people get stuck.

A local log at `~/.hashsmith/log.jsonl`, written by hooks, not by the model: which skill ran, start
and end time, how many developer replies it took (waits for a yes), and whether it finished or was
abandoned (another skill or session end before its last step). No code, ticket text or prompts.
A CLI `log-summary` prints a shareable summary; pilot users send it with their feedback.

- Likely hooks: `UserPromptSubmit` (a `/hashsmith:*` command starts a run; a skill started from
  plain words needs a hook on the Skill tool; other prompts during a
  run count as replies) and `Stop`/`SessionEnd`. Confirm the hook events and their inputs in Claude
  Code's hooks docs before building. A hook that fails here must never block the session (it
  logs nothing; this is not a guard).
- Claude Code's OpenTelemetry export stays optional and out of the plugin (a plugin cannot set it;
  each person's `~/.claude/settings.json` can). Only if the pilot needs more than this log.

### 6. Guards only in Hashsmith projects

`git-guard` and `env-guard` print nothing (no opinion) outside a repository or workspace with a
`hashsmith.json`, the way `hashops-scope` already finds it (`readConfig`, `readWorkspace` in
`hooks/lib.mjs`). Inside one they stay exactly as they are, still failing closed. Outside one the
project's own permissions decide.

- **A `hashsmith.json` that exists but cannot be read keeps the guards on.** `readConfig` returns
  null for both "missing" and "broken", so the guards need to tell them apart.
- `hashops-scope` still denies tools outside its list on Hashsmith's own connection everywhere.
  That is least tool access, not a project block, and it stays.

Update design §9 and add tests per guard: no file → no output; broken file → still guards.
This is a guardrail change: review it on its own before it joins the release.

### 7. Second reviewer re-runs only on problems

`work` §6 re-runs the whole chain each round, `diff-reviewer` included. Change: after fixes, re-run
the project's chain; re-run the `diff-reviewer` only when its last round had a critical or
important finding. Three rounds at most, as now. Same rule in `review` if it gains a loop.

### 8. Co-owners and housekeeping

- `CONTRIBUTING.md`: how a teammate proposes a skill change (feedback ticket → plan → PR), and one
  owner per skill named in the README.
- Remove the `skills/onboard-project` stub (CLAUDE.md open work).
- Champions, show-and-tell and delivery metrics are people work, not repo work.

## Slice 9 (hashops repo): GitHub moves the board

An org owner adds one GitHub organisation webhook for `pull_request` events. A HashOps edge function
receives it:

- Verifies `X-Hub-Signature-256` with the shared secret, following hashops' existing pattern for
  secret-authenticated functions (security-critical: no invented auth, conduct 8).
- Applies to every ticket named in a PR, Hashsmith's or not (decided), so everyone gets it.
- Reads ticket codes from the PR title (and the `ai/KEY-12-…` branch name as a fallback).
- `opened` / `reopened` / `ready_for_review` → the ticket's Review list; `closed` with `merged` →
  its QA list. A draft PR moves nothing.
- **Only moves forward:** opening never moves a ticket already in QA or Done, and merging never
  moves one out of Done. A redelivered event changes nothing.
- Unknown code or project: ignore, log, return 200.
- Open: how the function finds each project's Review and QA lists (list role in HashOps, or name
  match), and which target branches count as merged (a PR into another feature branch should not).
  Decide in the hashops session, from its schema.

**A ticket reaches QA when its PR is merged (decided 2026-12-23).** Today it is when the PR opens,
and QA runs on the PR's branch. This repo changes in the release, so `sync` and the webhook agree:

- design §4, `sync`'s table and `next`: an open PR keeps the ticket in Review; a merge moves it to QA.
- `qa` runs merged work on the base branch, as it already does for base-branch work.
- A QA failure after a merge starts a new branch. As with base-branch commits today, a merge older
  than the last QA failure does not send the ticket back to QA.
- `sync` treats a ticket already in its target list as nothing to do.

`sync` runs once per run and stays: work pushed straight to the base branch has no PR, so the
webhook never sees it. `next` and `qa` run it; `work` and `intake` stop (`next` → `work` syncs twice
today), and `work` checks only its own tickets with `ticket-state`. None of this waits for the
webhook: until it is live, `sync` makes the PR moves too.

## Slice 10 (new workflows repo): standards checked on the PR

- One private repository holds a reusable workflow and a small Node script (no dependencies) that
  checks the rules leads agree on. No AI in GitHub.
- **It warns and does not block during the pilot.** Leads decide later which rules block a merge.
- The rules must let a Quick change through: it has no ticket, no `ai/*` branch and maybe no tests.
  Proposed: the title has a ticket code, or the PR adds a changelog entry, or the title's type gets
  no entry (`chore`, `docs`, `refactor`, …). In projects without a hand-kept changelog, a
  conventional title is enough. Missing tests and an odd branch name are only ever warnings.
- Repo settings → Actions → General → Access: allow the organisation's repositories.
- Once rules block: an org ruleset requires the workflow on PRs into the main branch.
  On GitHub Team this is a
  preview: try it on one repository first.
- Fallback if the ruleset cannot require it: a ~10-line caller workflow per repository, which
  `onboard` offers to add (a readiness row, after a yes).
- The AI review stays local: `work`'s second reviewer and `/hashsmith:review`.

## Release and rollout

1. Build slices 0–4 and 6–8 here, with slice 9's changes to this repo; the webhook and slice 10
   land in their own repos.
2. Run every touched eval live on a scratch HashOps project (CLAUDE.md open work), and `npm test`,
   `npm run validate`.
3. One version, one CHANGELOG section written for developers: what got faster first.
4. Pilot: the users leads pick update and use it on real work. Feedback through
   `/hashsmith:feedback` or directly to the maintainer. Anyone
   else who updates early joins the pilot.
5. Fix and re-release to the pilot; repeat as needed.
6. Announce only when both hold: pilot users say a small fix at Quick feels about as fast as plain
   Claude Code, and pilot users keep using it without being asked.

## Decisions to make before or during the build

1. **How the pilot gets the version first: settled 2026-12-23.** It ships from `main` as usual.
   Pilot users are asked to update; anyone else who updates early joins the pilot.
2. **Quick entry point.** Recommended: `/hashsmith:work` with free text and no ticket key. Option:
   a separate `/hashsmith:quick`.
3. **`preferences.questions`.** Recommended: remove it; Normal takes its `normal` behaviour and
   Careful its `detailed`. Also touches `config-keys.mjs`, the schema and the evals that pin a level.
   Needs a config migration in `check-config` (version stays 1, the key is
   read and ignored with a notice).
4. **Version number.** 0.14.0, or 1.0.0 to mark the new defaults. Maintainer's call.
5. **Webhook list lookup** (slice 9) and **PR rules** (slice 10): from the hashops schema and from
   leads.
