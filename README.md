# Hashsmith

> **Internal tool.** Hashsmith is built by Hashlogics for Hashlogics' own use. It is not a product,
> it is not supported outside Hashlogics, and the repository is private. It works only with the
> Hashlogics HashOps workspace.

Hashsmith is the Hashlogics AI developer. It is a [Claude Code](https://claude.com/claude-code)
plugin that takes work from requirements to a reviewed pull request, keeping the HashOps board in
step at every stage:

- **Requirements → tickets.** Paste notes, a client doc or a Slack thread, or name a HashOps
  meeting. Hashsmith reads the code, tells you what it would and would not build, and creates clear
  tickets in To Do.
- **Small fixes, right away.** Say what is wrong; it fixes it, runs the checks and gives you the
  commit message. No ticket, no plan to approve.
- **Tickets → code.** It plans a ticket, waits for your one yes, implements it in the project's own
  style, runs the project's checks until green, and hands the change to you, unstaged.
- **Code → QA.** Once your PR is merged, it runs the ticket's checks in a real browser on your local
  app, attaches screenshots to the ticket, and moves it to Done or back to To Do.
- **The board follows along.** Every ticket it touches moves through To Do → In Progress → Review
  → QA → Done, with a comment at each step.

**You stay in charge.** Hashsmith never pushes, deploys or touches a real environment, and commits only
when you say so. You review every change; the push and the PR are yours.

**Status: 0.15.0** (`onboard`, `intake`, `next`, `work`, `sync`, `design`, `qa`, `review`,
`triage`, `quality`, `security`, `feedback`, `health-check`, `config`). Changes: [`CHANGELOG.md`](CHANGELOG.md).

## How it fits together

```
 you ──▶ Claude Code + Hashsmith plugin ──▶ HashOps (MCP: projects, boards, tickets, comments, files)
              │            │
              │            └──▶ your project's repo (code, its CLAUDE.md, its checks, git read-only)
              └──▶ browser (Playwright: design screenshots, QA on localhost)
```

- **The plugin** adds `/hashsmith:*` commands, helper agents, guardrail hooks and two MCP
  servers to every Claude Code session.
- **This repo is also a marketplace**, named `hashlogics`: a Git repo that lists plugins. Claude
  Code installs from it with your own GitHub access; there is no server and nothing is published.
- **Each project has a `hashsmith.json`**, committed in that project's repo. It links the repo to its
  HashOps project, board and lists, so nobody has to say which board to use.

## Before you start

| You need | Check |
| --- | --- |
| Claude Code | `claude --version` |
| Node.js 22 or newer | `node --version` |
| Read access to `github.com/Hashlogics/hashsmith` (private), and git credentials that can clone it | `git ls-remote git@github.com:Hashlogics/hashsmith.git` |
| The GitHub CLI, signed in (Hashsmith reads PR states with it) | `gh auth status` |
| A HashOps account in the Hashlogics workspace | you can sign in to HashOps |
| For QA and design screenshots: the project's local stack runs on your machine | the project's own setup docs |

## Set it up (once per machine)

1. **Add the marketplace and install the plugin.** In Claude Code:
   ```
   /plugin marketplace add Hashlogics/hashsmith
   /plugin install hashsmith@hashlogics
   ```
   Turn on auto-update for the `hashlogics` marketplace when Claude Code offers it.
2. **Install the browser** that design and QA use:
   ```
   npx playwright install chromium
   ```
3. **Sign in to HashOps for Hashsmith.** Run `/mcp`, choose `plugin:hashsmith:hashops`,
   Authenticate, then Approve on the HashOps page. You act as yourself, with your own HashOps
   access. You need this even if you already connected HashOps another way (for example
   `peoplemuster` from the in-app Connect dialog): Hashsmith has its own connection, so that its
   project guard applies. Keep the other one for your own HashOps tasks (Daily Recaps, to-dos,
   leave): Hashsmith's connection denies them.
4. **Restart Claude Code.** The first line of a new session says `Hashsmith 0.15.0`.

Optional tools you install yourself (Hashsmith does not declare them, so you never run two
copies): a SonarQube MCP server (issues on changed files during self-review) and the official
`sentry` plugin (issue details). A skill that wants a tool you don't have skips that check and
says so.

## Set up a project (once per project)

1. Start Claude Code **inside the project's own folder**. A folder holding several repositories
   offers to onboard them as one workspace (for one product only: see "One product, several
   repositories" below); in any other folder that is not a repository, Hashsmith is inactive:
   ```
   cd ~/Sites/hashlogics/<project>
   claude
   ```
2. Run `/hashsmith:onboard`. It:
   - finds the project's HashOps project from its repository link, and its active board;
   - maps the board's lists, offering to add a **QA** list and a **`hashsmith`** tag if they are missing;
   - fills in the base branch, the local URL and the tool keys, and takes the recommended
     answer for the rest (branch policy, changelog), listed for you to change;
   - checks your machine and prints a readiness report: pass, fail or blocked for each item, with
     the fix;
   - checks `hashsmith.json`, shows it and writes it after your yes.

   **To change a setting later, run `/hashsmith:config`.** Run `/hashsmith:onboard` again when the
   HashOps project, board or lists changed.
3. Commit `hashsmith.json` with your next PR. Teammates then skip the lookup.

If the project's `.claude/settings.json` denies `git switch`, move `Bash(git switch *)` from deny to
ask (keep `git checkout *` denied), so Hashsmith can create its `ai/*` branches. Onboarding tells
you when that is needed.

### How much Hashsmith asks

One plan, one yes. Before it writes anything for a ticket, Hashsmith shows what it understood, what
it will change and what it will post or move; your yes covers all of it, handoff included. It asks
again only when something the plan did not say comes up, for the branch switch prompt, and when it
thinks the ticket itself is wrong. A question with a safe answer is not asked but listed under
**Assumed**. (The old `preferences.questions` setting is gone; you can delete it.)

`work` has three speeds. Hashsmith picks one and says which; your word wins ("quick", "careful"):

| Speed | For | You are asked |
| --- | --- | --- |
| **Quick** | a small fix in your own words, no ticket: `/hashsmith:work the export button is cut off on mobile` | nothing: you get the change, the check results and a commit message |
| **Normal** | tickets, or a bigger change in your own words with "no ticket" | one yes, on the plan |
| **Careful** | login, permissions, payments, secrets, migrations, large changes | whether to build it, then the plan; a second reviewer reads the result |

A Quick change that turns out to touch a risky area, or to be big, stops and offers Careful.

### Make it fit your project: `/hashsmith:config`

`/hashsmith:config` shows one short table of what you can change, asks what you want different, and
changes it. Or say it straight away: `/hashsmith:config stay on my current branch`.

| Setting | Choices (the default first) |
| --- | --- |
| Tickets | on the HashOps board, or no board |
| Branches | a new `ai/` branch per ticket, your checked-out branch, or ask before each switch |
| Commits | Hashsmith commits when you say yes, or you commit yourself |
| Testing (QA) | in the browser on your local app, or from code and tests |
| Changelog | Hashsmith writes it, a tool builds it from commits, or none |
| Sonar, Sentry | the project's name there, when you use them |

These are shared: once you commit `hashsmith.json`, everyone on the project gets them. For one task
only, say it in the request: "quick", "careful", "no ticket". How code should look belongs in the
project's `CLAUDE.md`. `/hashsmith:config all` lists every key, ids included.

**No board.** For a project tracked in Jira, Trello or nowhere, choose "no board". You paste a ticket
or describe the work; `work`, `intake`, `triage`, `quality`, `security`, `review` and `qa` do the same job and
give you the result in chat, ready to paste. Hashsmith does not connect to the other tool, and `sync`
and `health-check` need HashOps. Not available in a workspace of several repositories.

**Editor support.** `hashsmith.json`'s JSON Schema ships with the plugin. The plugin's folder
changes with each version, so keep a copy and refresh it after an update:

```
node <Hashsmith CLI> config-help --schema > ~/.hashsmith/hashsmith.schema.json
```

`/hashsmith:config schema` prints this command with the real `<Hashsmith CLI>` path. In VS Code, add to
your user settings (with your home folder's absolute path):

```json
"json.schemas": [{ "fileMatch": ["/hashsmith.json"], "url": "file:///Users/you/.hashsmith/hashsmith.schema.json" }]
```

### One product, several repositories

When one product (one HashOps project and board) has its code in several repositories, for
example a backend, a frontend and a mobile app under one folder, you can work from that folder
as one **workspace**, or one repository per session. Either way, tag each ticket with the
repository it belongs to, `repo:<folder name>` (create the tags once in HashOps); a ticket that
needs several gets one tag per repository.

**One workspace session.** Start Claude Code in the parent folder and run
`/hashsmith:onboard`. Pick the repositories; Hashsmith settles the project and board once,
gives each repository its own `hashsmith.json` (its own base branch, branch policy and QA settings)
and writes a small `hashsmith.json` in the parent folder that lists them. Commit each repository's
file in that repository; the parent folder's file is outside every repository, so keep a copy where
the team finds it. Claude Code applies the parent folder's `.claude/settings.json` there, not each
repository's: copy the rules you need into it. In a new session there, every command works across
the repositories: `work` gives a ticket one branch, check run, patch and PR per repository, `sync`
moves it to QA once every part is delivered, and `qa` passes it once every part passes. A ticket
with no `repo:` tag makes Hashsmith ask which repositories it needs.

**One repository per session.** Onboard each repository from its own folder, choosing the same
project and board. Run `/hashsmith:work` from the repository's own session: a ticket tagged only
for another repository gets a concern naming it, and one tagged for several is planned for this
repository's part only. A repository of a workspace opened on its own works this way too.

## Use it every day

Start Claude Code in the project and run **`/hashsmith:next`**. That is the one command to
remember: it brings the board in step with git and proposes the most useful next step. You can
always just say what you want instead.

| Command | What it does |
| --- | --- |
| `/hashsmith:next` | Reads the board and proposes, in this order: fix a QA bounce, QA what's waiting, finish a handoff, work the next ticket (from a list before To Do, such as Backlog, when To Do is empty), intake, or fill the health report when the project has none |
| `/hashsmith:intake` | Paste notes, a doc or a Slack thread, or name a HashOps meeting. Hashsmith reads the code, checks the board for duplicates, says whether and how it would build each, and shows the draft tickets in the same message; your one yes creates them in To Do. "Just make the tickets" skips its opinion |
| `/hashsmith:work [KEY-12 \| what to fix]` | A small fix in your words: done right away, with the checks and a commit message. A ticket: one plan, your one yes, then it creates `ai/KEY-12-…` (you approve the switch), implements, runs the project's checks until green, and hands off in Review with the change unstaged |
| `/hashsmith:sync` | Moves tickets to match git and tells you what moved: Review → QA once the PR is merged. `next` and `qa` run it for you |
| `/hashsmith:design` | Designs or polishes a screen. Your project's design rules come first, then your own, then Hashsmith's taste kit. It takes screenshots at desktop and mobile widths and does up to three critique rounds. `work` runs it for UI tickets |
| `/hashsmith:qa [KEY-12]` | Checks merged work on your local app only, from the up-to-date base branch, logged in as the right test user. After your yes to the steps it runs each acceptance criterion, attaches screenshots, and moves the ticket to Done or back to To Do with the failing steps. A project with no web UI is checked against its code and tests instead |
| `/hashsmith:review [KEY-12 \| branch]` | Reviews a change outside a ticket flow: your branch (with its uncommitted changes), a teammate's branch, or a ticket's work before QA. It runs your project's checks when the code is checked out (otherwise they show as blocked), gets a fresh-eyes review against the ticket's acceptance criteria, and reports findings with file and line. Changes nothing; it posts the result on the ticket only after your yes |
| `/hashsmith:feedback [what went wrong]` | Files one ticket per point on the Hashsmith board's Backlog, with you as the reporter, after your yes. Written in general terms (no client, project or code specifics), with a concrete before/after edit to the skill. Works in any repo |
| `/hashsmith:health-check` | Fills in the project's HashOps health report (leads only). It audits the repo against each checklist item with evidence, asks you what the code can't show, shows the draft and projected score, and marks the items after your yes. You press **Mark as Completed** in HashOps |
| `/hashsmith:onboard` | Set up the project's `hashsmith.json`, or review every setting and change the ones you pick |
| `/hashsmith:config [what you want different]` | Shows what you can change in one short table, and changes it: tickets, branches, QA, changelog, tools |
| `/hashsmith:triage <Sentry link or error>` | Finds the root cause of a production bug in the code, says how sure it is, and drafts one ticket. Changes no code |
| `/hashsmith:quality` | Turns your project's lint, Sonar and coverage findings into at most five tickets worth doing, best first. Fixes nothing itself |
| `/hashsmith:security [area]` | Audits the code for security flaws, whatever the stack: who can reach what, injection, secrets, data leaks, packages, CI. Shows confirmed flaws with file, line and fix, then what a person must check and what it could not check. The report stays on your machine; it offers tickets for the serious ones. Fixes nothing itself |

### A ticket's life

```
notes, docs, meetings ──/intake──▶ To Do
To Do ──/work──▶ In Progress ──checks green──▶ Review        (handoff comment, branch ai/KEY-12-slug)
Review ──commit (you, or Hashsmith on your yes); you push, open a PR; it is merged──▶ /sync ──▶ QA
QA ──/qa passes──▶ Done
QA ──/qa fails──▶ To Do                                       (the failing steps; /work fixes them first)
```

Hashsmith works on one uncommitted batch at a time. It starts a new branch only on a clean
working tree, because your uncommitted change would otherwise follow it to the new branch.

## What the guardrails do

These hooks run in every onboarded project, whatever you ask. In a repository without a
`hashsmith.json` the git and env guards stay out of your way:

| Hook | Does |
| --- | --- |
| `session-start.mjs` | Loads the conduct rules, checks the session is one repo, shows what's new since your last version |
| `git-guard.mjs` | Allows read-only git. Asks before creating or switching to an `ai/*` branch, and before a commit of files named one by one. Denies every other git write: push, amend, `--no-verify`, reset, stash and the rest |
| `env-guard.mjs` | Denies reading `.env*` files (templates such as `.env.example` are fine). Asks before deploys, `db push` and operator scripts |
| `hashops-scope.mjs` | Lets this project's own ticket writes through without a prompt. Lets Hashsmith's HashOps connection call only the ~20 tools its skills use: approvals, people, HR records, policies and the rest are denied, even for admins. Asks when a call reaches a project, board or ticket other than this project's, and before a HashOps write through your own connection (for example `peoplemuster`) in an onboarded repo |
| `config-guard.mjs` | Blocks tokens, keys, emails and credential-named keys from `hashsmith.json`, which is committed |

A project's own `.claude/settings.json` deny rules still win.

## Updates

When a release is announced, update with auto-update, or run these in your terminal and restart
Claude Code:

```
claude plugin marketplace update hashlogics
claude plugin update hashsmith@hashlogics
```

Your next session starts with a short "what's new".

## Troubleshooting

| You see | Do |
| --- | --- |
| "Hashsmith … is inactive" | Start Claude Code in the project's own folder |
| "Run `/mcp`, choose `plugin:hashsmith:hashops`…" | Sign in again (step 3 above) |
| A readiness check is **blocked** | It could not run; the report says what to start (for example the local stack) |
| Hashsmith says it cannot commit: denied in a settings file | Move `Bash(git add *)` and `Bash(git commit *)` from `deny` to `ask` in the file it names |
| A `git switch` is denied | The project denies it: see "Set up a project" |
| HashOps says a write tool doesn't exist, or writes stop working | Your Connected apps level for this connection is Read only: in HashOps, open your profile → Connected apps and set Claude Code to **Work** |
| A HashOps call is denied: "only allows the tools its skills use" (for example logging time or a to-do) | Hashsmith's connection is for ticket work only. Log your Daily Recap or to-do in the HashOps app, or through your own HashOps connection (for example `peoplemuster`), which asks before each write in an onboarded project |
| A HashOps call asks "reaches outside this project" | Say no unless you meant it. If `hashsmith.json` is stale, run `/hashsmith:onboard` |
| Design or QA says the browser is missing | `npx playwright install chromium`, then restart Claude Code |

## Feedback

Run `/hashsmith:feedback <what went wrong>` in the session where it happened, while the context is
still there. Each point becomes a ticket on the Hashsmith board (Backlog, tag `feedback`) with you
as the reporter; a point someone already reported is still filed, tagged `duplicate` and linked to
the first one. `work` and `sync` also offer it at their checkpoints. Without HashOps, the report
is saved to `~/.hashsmith/feedback/` for you to hand to the maintainer.

## Working on Hashsmith itself

Start with [`CLAUDE.md`](CLAUDE.md) (commands, rules, open work), then
[`docs/architecture.md`](docs/architecture.md) (how the pieces fit) and
[`docs/design.md`](docs/design.md) (the spec and every decision behind it).
[`CONTRIBUTING.md`](CONTRIBUTING.md) says how a change gets in and who looks after each skill.
