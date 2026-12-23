# Hashsmith

> **Internal tool.** Hashsmith is built by Hashlogics for Hashlogics' own use. It is not a product,
> it is not supported outside Hashlogics, and the repository is private. It works only with the
> Hashlogics HashOps workspace.

Hashsmith is the Hashlogics AI developer. It is a [Claude Code](https://claude.com/claude-code)
plugin that takes work from requirements to a reviewed pull request, keeping the HashOps board in
step at every stage:

- **Requirements → tickets.** Paste notes, a client doc or a Slack thread, or name a HashOps
  meeting. Hashsmith reads the code, asks its questions once, and creates clear tickets in To Do.
- **Tickets → code.** It plans a ticket, waits for your yes, implements it in the project's own
  style, runs the project's checks until green, and hands the change to you, unstaged.
- **Code → QA.** Once your PR is open, it runs the ticket's checks in a real browser on your local
  app, attaches screenshots to the ticket, and moves it to Done or back to To Do.
- **The board follows along.** Every ticket it touches moves through To Do → In Progress → Review
  → QA → Done, with a comment at each step.

**You stay in charge.** Hashsmith never commits, pushes, deploys or touches a real environment. You
review every change and do the commit, the push and the PR yourself.

**Status: 0.13.0** (`onboard`, `intake`, `next`, `work`, `sync`, `design`, `qa`,
`feedback`, `health-check`, `config`, `review`). Next: `triage`. Changes: [`CHANGELOG.md`](CHANGELOG.md).

## How it fits together

```
 you ──▶ Claude Code + Hashsmith plugin ──▶ HashOps (MCP: projects, boards, tickets, comments, files)
              │            │
              │            └──▶ your project's repo (code, its CLAUDE.md, its checks, git read-only)
              └──▶ browser (Playwright: design screenshots, QA on localhost)
```

- **The plugin** adds `/hashsmith:*` commands, two helper agents, guardrail hooks and two MCP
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
4. **Restart Claude Code.** The first line of a new session says `Hashsmith 0.8.1`.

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
   - fills in the base branch, the local URL and the tool keys, and asks the rest (branch policy,
     changelog, how much Hashsmith asks), each with a recommended answer;
   - checks your machine and prints a readiness report: pass, fail or blocked for each item, with
     the fix;
   - checks `hashsmith.json`, shows it and writes it after your yes.

   **To change a setting later, run `/hashsmith:onboard` again.** It checks the HashOps ids
   quietly, shows every setting in one table and asks "Change any?"; only the sections you pick
   are asked again, then you see each change as `key: old → new` before one yes writes it.
3. Commit `hashsmith.json` with your next PR. Teammates then skip the lookup.

If the project's `.claude/settings.json` denies `git switch`, move `Bash(git switch *)` from deny to
ask (keep `git checkout *` denied), so Hashsmith can create its `ai/*` branches. Onboarding tells
you when that is needed.

### How much Hashsmith asks

`"preferences": {"questions": "normal"}` in `hashsmith.json` (the default) lets Hashsmith take each
recommended answer and list it under **Assumed** next to the one yes it asks for: when a ticket's
assessment is OK, `work` shows the brief and the plan together. `"detailed"` asks every question batch. To choose for
yourself only, run `/hashsmith:onboard`, pick **preferences** and answer "just for you": it writes
`~/.hashsmith/settings.json` after your yes (or put the same block there yourself); the CLI's
`settings` shows which value applies and where it comes from. Both levels still ask before every HashOps write, every
branch switch and on every assessment Concern or Stop.

### Every setting: `/hashsmith:config`

`/hashsmith:config` shows every `hashsmith.json` key with its allowed values, its default, this
project's value and where that comes from (`team`, `personal`, `default`, or `unset`: looked up
when needed), plus the learned keys. It changes nothing; `/hashsmith:onboard` changes a value.

**Editor support.** `hashsmith.json`'s JSON Schema ships with the plugin. The plugin's folder
changes with each version, so keep a copy and refresh it after an update:

```
node <Hashsmith CLI> config-help --schema > ~/.hashsmith/hashsmith.schema.json
```

`/hashsmith:config` prints this command with the real `<Hashsmith CLI>` path. In VS Code, add to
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
| `/hashsmith:intake` | Paste notes, a doc or a Slack thread, or name a HashOps meeting. Hashsmith reads the code, checks the board for duplicates, asks its questions once, shows draft tickets, and creates them in To Do after your yes |
| `/hashsmith:work [KEY-12]` | Briefs you on the ticket in plain words, then plans it and waits for your yes. Then it creates `ai/KEY-12-…` (you approve), implements, runs the project's checks and a fresh-eyes review until green, and hands off in Review with the change unstaged |
| `/hashsmith:sync` | Moves tickets to match git, after your yes: Review → QA once the PR is open |
| `/hashsmith:design` | Designs or polishes a screen. Your project's design rules come first, then your own, then Hashsmith's taste kit. It takes screenshots at desktop and mobile widths and does up to three critique rounds. `work` runs it for UI tickets |
| `/hashsmith:qa [KEY-12]` | On your local app only: switches to the PR branch (you approve) and logs in as the right test user. Then it runs each acceptance criterion with screenshots attached to the ticket, and moves the ticket to Done or back to To Do with the failing steps. A project with no web UI is checked against its code and tests instead |
| `/hashsmith:review [KEY-12 \| branch]` | Reviews a change outside a ticket flow: your branch (with its uncommitted changes), a teammate's branch, or a ticket's work before QA. It runs your project's checks when the code is checked out (otherwise they show as blocked), gets a fresh-eyes review against the ticket's acceptance criteria, and reports findings with file and line. Changes nothing; it posts the result on the ticket only after your yes |
| `/hashsmith:feedback [what went wrong]` | Files one ticket per point on the Hashsmith board's Backlog, with you as the reporter, after your yes. Written in general terms (no client, project or code specifics), with a concrete before/after edit to the skill. Works in any repo |
| `/hashsmith:health-check` | Fills in the project's HashOps health report (leads only). It audits the repo against each checklist item with evidence, asks you what the code can't show, shows the draft and projected score, and marks the items after your yes. You press **Mark as Completed** in HashOps |
| `/hashsmith:onboard` | Set up the project's `hashsmith.json`, or review every setting and change the ones you pick (your own question level too). Was `/hashsmith:onboard-project` until 0.12.0 |
| `/hashsmith:config` | Shows every `hashsmith.json` setting: allowed values, default, this project's value and where it comes from, and how to set your own. Read-only |

### A ticket's life

```
notes, docs, meetings ──/intake──▶ To Do
To Do ──/work──▶ In Progress ──checks green──▶ Review        (handoff comment, branch ai/KEY-12-slug)
Review ──you commit, push, open a PR──▶ /sync ──▶ QA
QA ──/qa passes──▶ Done
QA ──/qa fails──▶ To Do                                       (the failing steps; /work fixes them first)
```

Hashsmith works on one uncommitted batch at a time. It starts a new branch only on a clean
working tree, because your uncommitted change would otherwise follow it to the new branch.

## What the guardrails do

These hooks run in every session, in every project, whatever you ask:

| Hook | Does |
| --- | --- |
| `session-start.mjs` | Loads the conduct rules, checks the session is one repo, shows what's new since your last version |
| `git-guard.mjs` | Allows read-only git. Asks before creating or switching to an `ai/*` branch. Denies every other git write |
| `env-guard.mjs` | Denies reading `.env*` files (templates such as `.env.example` are fine). Asks before deploys, `db push` and operator scripts |
| `hashops-scope.mjs` | Lets Hashsmith's HashOps connection call only the ~20 tools its skills use: approvals, people, HR records, policies and the rest are denied, even for admins. Asks when a call reaches a project, board or ticket other than this project's, and before a HashOps write through your own connection (for example `peoplemuster`) in an onboarded repo |
| `config-guard.mjs` | Blocks tokens, keys, emails and credential-named keys from `hashsmith.json`, which is committed |

A project's own `.claude/settings.json` deny rules still win.

## Updates

When a release is announced, update with auto-update or `/plugin marketplace update hashlogics`.
Your next session starts with a short "what's new".

## Troubleshooting

| You see | Do |
| --- | --- |
| "Hashsmith … is inactive" | Start Claude Code in the project's own folder |
| "Run `/mcp`, choose `plugin:hashsmith:hashops`…" | Sign in again (step 3 above) |
| A readiness check is **blocked** | It could not run; the report says what to start (for example the local stack) |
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
