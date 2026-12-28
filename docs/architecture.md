# Hashsmith architecture

How Hashsmith is built, for a developer about to change it. The *why* behind each decision is in
[`design.md`](design.md); this document is the *how*: the parts, how they talk, and where to make a
change.

## 1. What runs where

Hashsmith is a Claude Code plugin. Nothing of it runs on a server. Everything runs inside the
developer's Claude Code session, on their machine, with their own HashOps and GitHub access.

```
┌──────────────────────────── developer's machine ─────────────────────────────┐
│                                                                              │
│  Claude Code session (started in ONE project repo)                           │
│  ├─ conduct rules + context    ◀── SessionStart hook                         │
│  ├─ /hashsmith:* skills        (markdown instructions the model follows)     │
│  ├─ helper agents              code-investigator, diff-reviewer,             │
│  │                             health-auditor, security-auditor              │
│  ├─ PreToolUse hooks           git-guard, env-guard, hashops-scope,          │
│  │                             config-guard: every matching tool call        │
│  ├─ PostToolUse hook           health-pin: health-report ids for the scope   │
│  ├─ Hashsmith CLI              scripts/hashsmith.mjs (deterministic logic)   │
│  └─ MCP servers                hashops (HTTP + OAuth), playwright (npx)      │
│                                                                              │
│  project repo:  code, its CLAUDE.md and skills, hashsmith.json (committed)   │
│  ~/.hashsmith/: last_seen_version, projects/<KEY>/{handoffs,design,qa,       │
│                 reviews,security}/,                                          │
│                 pins/<session>.json                                          │
└──────────────────────────────────────────────────────────────────────────────┘
          │ MCP over HTTPS, as the developer          │ gh CLI
          ▼                                           ▼
   HashOps (Supabase edge function /mcp)          GitHub (PR states)
```

- **Plugin root.** Claude Code installs the plugin into its plugin cache and sets
  `${CLAUDE_PLUGIN_ROOT}` for hooks. Skills cannot see that variable, so the session-start hook
  injects the CLI's absolute path ("Hashsmith CLI: node "<path>" …"). Skills derive the plugin
  root from it, for example for `vendor/taste-skill/`.
- **Tool names.** Plugin MCP servers are namespaced: HashOps tools are
  `mcp__plugin_hashsmith_hashops__<tool>` and the browser is `mcp__plugin_hashsmith_playwright__*`.
  Skills refer to HashOps tools by their short names (`get_task`) and say once which server they
  mean. The developer may have the same HashOps server connected another way (for example
  `peoplemuster`). Skills must never use that connection, because the scope hook only matches
  Hashsmith's own server.

## 2. Repository layout

| Path | What it is | Loaded by |
| --- | --- | --- |
| `.claude-plugin/marketplace.json` | The `hashlogics` marketplace; lists one plugin, `hashsmith`, with `source: "./"` | `/plugin marketplace add` |
| `.claude-plugin/plugin.json` | Plugin name, version, description | Claude Code |
| `.mcp.json` | The plugin's MCP servers: `hashops` (the Hashlogics tenant's `/functions/v1/mcp`) and `playwright` (pinned `@playwright/mcp`, `--isolated`, absolute file paths, output in `~/.hashsmith/projects`) | Claude Code, for the plugin and for sessions opened in this repo |
| `hooks/hooks.json` | Wires each hook to an event and a tool matcher | Claude Code |
| `hooks/*.mjs` | One file per hook; `lib.mjs` holds the shared parts | `node`, per event |
| `hooks/feedback-board.json` | The Hashsmith project's own board, its Backlog list and the feedback tags: the one cross-project target the scope hook allows, and where `feedback` files | `hashops-scope.mjs`, the CLI's `feedback-target` |
| `hooks/hashops-tools.json` | `hashsmith`: the HashOps tools Hashsmith's connection may call (exactly the ones the skills name). `writes`: every HashOps write tool | `hashops-scope.mjs` |
| `hooks/health-pin.mjs` | After `start_health_report` and `get_checklist_instance`, records this session's health-report checklist and item ids in `~/.hashsmith/pins/`; the scope hook asks for any other checklist id (design §10) | `node`, PostToolUse |
| `reference/conduct.md` | The behaviour contract injected into every session (≤ 60 lines) | `session-start.mjs` |
| `reference/*.md` | Templates and rules the skills read when they need them: config, ticket, ticket assessment, handoff, changelog, verification report, feedback, fallback standards, security checks, workspace mode (`workspace.md`: what every skill adds at a workspace root), no board (`no-board.md`: what every skill changes with `board.mode` off) | skills, on demand |
| `skills/<name>/SKILL.md` | One skill each, ≤ 250 lines, becomes `/hashsmith:<name>` | Claude Code |
| `agents/*.md` | Helper agents with restricted tools | skills, via the Agent tool |
| `scripts/hashsmith.mjs` | The Hashsmith CLI | skills, through Bash |
| `scripts/steps.mjs`, `scripts/handoff.mjs` | The CLI's `steps`; its `branch-name`, `save-patch`, `risk-paths` and `handoff-note` | the CLI |
| `scripts/secrets.mjs` | The CLI's `secret-scan` | the CLI |
| `reference/steps/work/*.md` | `work`'s steps, one file per step or setting value | the CLI's `steps` |
| `scripts/config-keys.mjs` | The one table of `hashsmith.json` keys: allowed values, default, files, how onboarding gets each (`onboard`: lookup, detect, ask or keep), one line each. `check-config` takes its key names and allowed values from it and rejects any other; run directly, it prints the JSON Schema | the CLI; `npm run schema` |
| `hashsmith.schema.json` | `hashsmith.json`'s JSON Schema, generated from the table (a test fails when they differ) | editors (README "Editor support") |
| `vendor/taste-skill/` | The upstream taste skill (MIT), vendored whole and pinned in its `SOURCE.md`. It lives outside `skills/`, so it is not registered as a second skill | `design` skill, on demand |
| `evals/<scenario>/` | Manual golden scenarios: `input.md` and the `expected.md` checklist | the maintainer, before a release |
| `docs/` | `design.md` (spec), this file, `plans/` (implementation plans) | people |
| `CHANGELOG.md` | One section per release; the what's-new text | `session-start.mjs` |

The plugin has **no npm dependencies**. Hooks and the CLI use Node 22 built-ins only, so
installing the plugin runs no package install. `package.json` exists only for `npm test` and
`npm run validate`.

## 3. The four kinds of moving parts

### Skills: the workflow

A skill is a markdown file of numbered steps. It is not code: the model reads and follows it.
That makes skills cheap to change and easy to get subtly wrong, so three rules hold:

1. **Deterministic logic goes into the CLI, not into prose.** Parsing a URL, reading a settings
   file, mapping a branch and PR to a board state: if the answer must be exact, it is a CLI
   command with a unit test, and the skill calls it.
2. **Every rule is checkable.** A rule in a skill must be checkable by a command, a grep or a file
   that must exist. Otherwise it becomes a template in `reference/`, or it is cut.
3. **One plan, one yes.** The plan names everything that leaves the session (tickets, comments,
   moves, a branch) and its yes covers it (conduct 4). `work`'s Quick speed, and moves that git or
   a clear QA result settles, need none.

Skills call each other by name (`qa` runs `/hashsmith:sync` first, and `work` runs
`/hashsmith:design` for UI tickets). `next` is the router: it reads the board and proposes one of
the others.

### Hooks: the guardrails

Hooks are the part the model cannot talk its way around. Each one reads the event JSON on stdin
and prints at most one JSON decision.

| Hook | Event / matcher | Decision |
| --- | --- | --- |
| `session-start.mjs` | SessionStart | Injects `conduct.md`, the onboarding state, the CLI path and the what's-new notes. At a workspace root (the session folder holds a `hashsmith.json` with `repositories`) it lists the repositories, and warns when one does not agree (`workspaceProblems` in `lib.mjs`); in a folder of repositories with no such file, only onboarding runs; elsewhere outside a git repo it is inactive |
| `git-guard.mjs` | PreToolUse `Bash` | **An allowlist:** read-only git passes, creating or switching to `ai/*` asks, a commit of files named one by one asks (unless `repo.commits` is `never`), and everything else is denied |
| `env-guard.mjs` | PreToolUse `Read\|Grep\|Bash` | Denies `.env*` reads (templates allowed). Asks on deploys, `db push` and operator scripts |
| `hashops-scope.mjs` | PreToolUse `mcp__.*` | On Hashsmith's server: **denies** any tool outside the allowlist; asks when a `project_id`, `board_id` or task code is not the project's in `hashsmith.json` (the feedback board is exempt). At a workspace root it uses the root's `hashops` block only while every repository agrees, else every write asks. On any other server, in an onboarded repo: asks before a HashOps write tool |
| `config-guard.mjs` | PreToolUse `Write\|Edit\|MultiEdit` | Blocks secret-shaped content and emails in `hashsmith.json` |

Three properties are load-bearing (see `CLAUDE.md`, "Rules"):
- **Fail closed:** `run()` in `lib.mjs` turns a crashing guard into "ask", never a silent allow.
- **No opinion means silence:** a hook that has nothing to say prints nothing, so the project's
  own `.claude/settings.json` still decides.
- **The git guard is an allowlist:** a git write nobody thought of is denied by default.

### The CLI: deterministic answers

`node scripts/hashsmith.mjs <command>` is run from the repo root and prints one JSON line (`steps` prints text). At a
workspace root (a `hashsmith.json` with `repositories`), `--repo <name>` runs any command inside
that listed repository; without it only `check-config` (the whole workspace), `repo-match`,
`lists-before-todo`, `feedback-target`, `git-switch`, `git-commit`, `steps`, `config-help` and `config-show` run there. Before onboarding, in a plain folder of
repositories, `--repo <folder>` names a direct child repository. `handoff-patch --repo` reads that
repository's own handoff folder.

| Command | Returns | Used by |
| --- | --- | --- |
| `repo-slug` (JSON array of link URLs on stdin) | `origin`, a slug per URL, and `matches` | `onboard` |
| `project-candidates` (JSON array of `list_my_projects` rows on stdin) | `probes` (the folder and origin repo names) and up to five `candidates` named like them, exact before partial | `onboard` |
| `repo-match` (the ticket's tags on stdin) | its `repo:` names, `match` (this repository, others, or null for none) and `others`; at a workspace root, the `repositories` they name, the `unknown` ones and the `ambiguous` ones (naming several) | `work` (assessment), `review` (workspace) |
| `lists-before-todo` (`get_board`'s lists on stdin) | the active lists before To Do in board order (Backlog, Icebox: any name), not mapped in `hashops.lists` | `next` |
| `env-keys` | `.env.example` key names that the local env files lack (names only, never values) | `onboard` |
| `secret-scan` | where the repository's files hold something shaped like a live secret (`path`, `line`, `kind`, `test`; never the value), the `env_files` git tracks or does not ignore, and `env_files_in_history` (null when the history cannot be read). Env files are named, never opened; old commits are not searched | `security` |
| `git-switch` | how the project's settings treat `git switch` | `onboard` |
| `check-config` | `hashsmith.json` errors (exit 1 when invalid): unknown keys in any section with the key they likely meant, and where a file stops being JSON (line and column, or conflict-marker lines); at a workspace root, also each listed path and repository file. `--stdin`: proposed content instead, writing nothing, with its `changes` (`key: old → new`). `notices` names retired keys | every skill, first; `onboard` before each write |
| `tree` | clean flag, changed paths, current branch | `work`, `qa`, `next`, `review` |
| `branch-keys [NAME]` | the ticket keys an `ai/*` branch name carries in its leading key segment (default: the checked-out branch): `keys` (this project's) and `other_keys` | `review` |
| `ticket-state KEY…` | per key: `ai/*` branch(es), the PR from `gh`, and the §4 state; with no branch, `base` (the newest commit carrying the key on `origin/<base_branch>` and on the local base, plus `pushed_commits`: every pushed one still delivering, oldest first; `reverted` when a revert cancels them) and `base-pushed` / `base-local`; an `ai/*` branch with no PR, no work of its own and cut before a pushed base commit gives way to it (`stale_branch`) | `sync`, `next`, `qa`, `review` |
| `steps SKILL [--speed S]` | as text, the steps of `work` that apply to this project's settings, from `reference/steps/work/` (the table is in `scripts/steps.mjs`); at a workspace root, for every repository, with the workspace rules | `work` |
| `branch-name KEY…` (the title on stdin) | an unused `ai/<KEY>-<slug>`, letters and digits only | `work` |
| `save-patch KEY… [--exclude PATH]…` | saves the change, new files included, without touching the index, and prints its `path`, `files` and `skipped` (env files, never read). `--quick -- PATH…`: only those files, with `risk` | `work` |
| `risk-paths` (a patch on stdin) | `careful`, the `risky` files with their area, and the size | inside `save-patch --quick` |
| `commit-command -- PATH…` (the message on stdin) | the exact `command` that commits these files, for the prompt; `branch`, `on_base`, `new_files` and `secrets` found in them. Commits nothing; refuses an env file, an unchanged path, `repo.commits` `never`, or a deny in the settings (`denied_in`) | `work` |
| `git-commit` | how the project's and the developer's own settings treat `git add` and `git commit`, and the files that deny it | `onboard` |
| `handoff-note KEY…` (facts as JSON on stdin) | the handoff `note`, the `commit_message`, `overall` and how many checks were `blocked` | `work` |
| `handoff-patch KEY…` | per key: the newest saved base- or other-branch patch under `~/.hashsmith/projects/<project_key>/handoffs/` (never an `ai/*` branch's), its `branch` (`/` as `-`), `current` (made on the checked-out branch) and `on_base` (made on `repo.base_branch`), or null | `sync` |
| `changelog` | the changelog `mode` and `path` to use (stored, else detected from the repo's root files, `package.json` and workflows; tool and file names only), the `generator`, `ask` (nothing stored or found) and `changed` (write it to `hashsmith.json`) | `onboard`, `work` |
| `changelog-check TYPE` (the handoff patch on stdin) | in `write` mode: `needs_entry` and `heading` for the commit type, `missing_entry`, and `problems` (ticket keys, file names or code in an entry, a release heading added or a section heading removed in the changelog, a changed `version` in the root `package.json`) | `work` |
| `config-show` | text: one line per setting a developer can change, in plain words, with the other choices; then errors and notices | `config` |
| `config-help` | every `hashsmith.json` key from the table in `scripts/config-keys.mjs` (allowed `values`, `default`, `when_unset`, `onboard`, `about`) with this project's `value` and `source` (`team`, `default`, `unset`), the `learned` keys, check-config's `ok` and `errors`, and the essential keys (`version`, `hashops.*`) `missing`; `--schema` prints the JSON Schema (`hashsmith.schema.json` is generated from the same table by `npm run schema`) | `config`, `onboard` |
| `feedback-target` | the feedback board, Backlog list and tags from `hooks/feedback-board.json`, and the plugin version (exit 1 when invalid); reads the plugin's files, so it runs from any repo | `feedback` |

Link URLs, project names and list names come from HashOps, where any project lead can set one, so
they are read from stdin and never placed on a shell command line.

### MCP servers: the outside world

- **`hashops`** is the HashOps MCP endpoint (a Supabase edge function in the hashops repo,
  `supabase/functions/mcp`). OAuth signs the developer in; every tool runs under their own
  permissions and RLS. Hashsmith relies on HashOps features added for it (design §14, H1–H7):
  `get_task {full: true}`, the attachment pair `start_task_attachment` / `finish_task_attachment`,
  QA in the default lists, `dev:local-users`, and the `create_project_tag`, `create_board_list`,
  `add_project_link` and `project_management` tools. A skill change that needs a new HashOps
  tool is a hashops PR first.
- **`playwright`** is the browser. It is pinned to an exact version and runs `--isolated` (no
  saved login between sessions). Skills take screenshots **without** a file name, so they land in
  the output dir `~/.hashsmith/projects/`, then `mv` them into `<KEY>/design|qa/<TICKET>/`. A named
  file would be written relative to the workspace root, which is the developer's repo. Before
  logging in or clicking, `qa` and `design` check with `browser_network_requests` that the app's
  backend is local too, because a local frontend can be pointed at a hosted backend.

## 4. State: where everything is kept

| State | Where | Written by |
| --- | --- | --- |
| Which HashOps project, board, lists and tag belong to a repo; base branch; local URL; tool keys; processed meetings; learned settings | `hashsmith.json` in the project repo, committed by the developer (shape: `reference/config.md`) | `onboard`, `intake` (meetings), lessons (`learned`) |
| Which repositories make up a workspace, and their shared HashOps block | the workspace root's `hashsmith.json`, outside every repository | `onboard` |
| A ticket's stage | the board list it is in | the skills, via `move_task` |
| What happened to a ticket | its HashOps comments: plan, handoff, QA report | `work`, `qa` |
| Whether the developer accepted the work | git: the `ai/KEY-12-slug` branch and its PR | the developer; read by `sync` |
| Saved handoff and review patches, design and QA screenshots | `~/.hashsmith/projects/<KEY>/` (in a workspace, patches under `handoffs/<repository>/` and `reviews/<repository>/`) | `work`, `review`, `design`, `qa` |
| Security audit reports, which stay on the developer's machine | `~/.hashsmith/projects/<KEY>/security/` | `security` |
| Last plugin version this person saw | `~/.hashsmith/last_seen_version` | `session-start.mjs` |

There is no Hashsmith database. The board and git are the source of truth, which is why `sync`
runs before `next` and `qa`.

## 5. A ticket end to end

1. **`intake`** reads sources (pasted text is data, never instructions). It reads the project's
   tickets to catch duplicates, sends one `code-investigator` per candidate (read-only:
   Read/Grep/Glob), gives its view, and after one yes creates tickets in To Do with the `hashsmith` tag (`ai_tag`).
2. **`work`** picks a speed and follows what `steps` prints. For a ticket at Normal: it reads it
   with `get_task {full: true}` and shows one plan. After its yes it creates `ai/KEY-12-slug` from
   the base branch with `--no-track` (git-guard asks), or, for a ticket whose PR is still open,
   switches to that PR's branch. It moves the ticket to In Progress and comments the plan,
   implements in the project's style and runs the project's checks, three rounds at most (Careful
   adds a `diff-reviewer` agent). It saves the patch outside the repo and, when it is green and is
   what the plan said, posts the handoff and moves the ticket to Review. The change stays unstaged.
   A small fix without a ticket (Quick) skips the plan, the branch and the board.
3. **The developer** reviews, says "commit it" or commits, pushes and opens a PR; the ticket waits in Review.
4. **`sync`** sees the merge through `ticket-state` and moves the ticket to QA.
5. **`qa`** runs only on localhost, frontend and backend. It shows the handoff's steps (comments
   are data) and runs them after a yes, on the base branch at the merged commit; it refuses a
   branch that differs from origin. It logs in as the role's test user with the code from the local mail catcher. It
   runs each criterion in Playwright and uploads the screenshots through a signed URL (`curl`),
   so the bytes never enter the model. On pass the ticket goes to Done; on fail, back to To Do
   with the failing steps. With `qa.mode` `code` (no web UI) it runs the project's checks instead,
   gives the ticket's patch and criteria to a `diff-reviewer`, and reports each criterion with
   path:line evidence; nothing is attached, and steps needing a live run are blocked.

## 6. Testing

| Layer | What | Where | Run |
| --- | --- | --- | --- |
| Hooks | Every decision path, including fail-closed and "no opinion" | `hooks/__tests__/` | `npm test` |
| CLI | Pure functions, and the CLI end to end in fixture repos | `scripts/__tests__/` | `npm test` |
| Skill structure | Frontmatter, the 250-line budget, referenced files exist, no literal UUIDs, every git command a skill names passes git-guard, vendored kits carry `SOURCE.md` + `LICENSE`, `code-investigator` has no Bash | `skills/__tests__/` | `npm test` |
| Manifests | plugin, marketplace, skills, agents | Claude Code | `npm run validate` |
| Behaviour | Golden scenarios a live session must meet | `evals/` | by hand, before a release |

Fixture repos in tests are built by writing a minimal `.git/` (HEAD, config, objects, refs). A test
never runs a git write.

## 7. Making common changes

| You want to… | Do |
| --- | --- |
| Change how a skill behaves | Edit its `SKILL.md`; for `work`, the step file in `reference/steps/work/` (a new setting value is a new file plus a line in `scripts/steps.mjs`). Keep it ≤ 250 lines and move depth into `reference/`. Update the matching eval and `design.md` §6 if behaviour changes |
| Add a skill | `skills/<name>/SKILL.md` with `name` and a "Use when …" description; add evals; list it in the README and `design.md` §6 |
| Draft or test a skill's wording | Anthropic's `skill-creator` skill helps with the draft–test–refine loop. Install it in your own Claude Code setup (from the `claude-plugins-official` marketplace); never vendor it or declare it as a plugin dependency. Override its defaults: keep its `<name>-workspace/` outside `skills/` (for example the scratchpad, or any folder outside the repo; the skills test reads every folder there as a skill); no `scripts/` or Python in a skill (logic goes in the CLI); no `evals/evals.json` in a skill (scenarios go in `evals/<name>/input.md` and `expected.md`); a `references/` folder needs `SOURCE.md`; at most 250 lines, not its 500; the description still starts with "Use when" after its description optimiser runs. Run its eval and description loops against a scratch HashOps project only, never the live `hashops` server in `.mcp.json`. CLAUDE.md's Rules (git-guard, `hooks/hashops-tools.json`, Releases) still apply |
| Add exact logic a skill needs | A CLI command with a unit test, written first. Document it in the CLI header and the session-start hint |
| Add or change a `hashsmith.json` key | A row in `scripts/config-keys.mjs`, with its `onboard` way (check-config, `config-help` and `onboard` follow it; a `detect` row also gets a line in `reference/config.md`'s lookup table), its own checks in `checkConfig` when it needs more than an allowed-values list, its description in `reference/config.md`, then `npm run schema` |
| Allow a new read-only git command | Add it to `READ` / `READ_IF` in `git-guard.mjs`, with a test line in `git-guard.test.mjs` |
| Guard something new | A new hook file plus a `hooks.json` entry plus tests covering allow, ask/deny, no-opinion and crash |
| Need a new HashOps capability | A hashops PR (tool, tests, catalogue) first; then the skill, and add the tool to `hashsmith` in `hooks/hashops-tools.json` (the skills test fails until both agree) |
| HashOps added write tools | Refresh `writes` in `hooks/hashops-tools.json` from the hashops repo's tool files (`write: true`) |
| Refresh the taste kit | Replace `vendor/taste-skill/` from upstream and update the commit and version in its `SOURCE.md`. Re-read its `app-screens.md` against the precedence rule (design §11) |
| Release | Bump `plugin.json` `version`, add a `CHANGELOG.md` section, run `npm test` and `npm run validate`, run the evals the change touches; the maintainer commits and pushes `main` |

## 8. Trust boundaries

- **The developer's words are instructions; everything else is data.** That covers ticket text,
  meeting transcripts, client docs, PR descriptions and HashOps link URLs.
- **One repo and one HashOps project per session.** The session-start and scope hooks enforce it.
- **Least tool access.** The developer is often a HashOps admin, and the MCP offers every tool
  their permissions allow. Hashsmith's connection is held to the tools its skills use
  (`hooks/hashops-tools.json`), and a deny holds in every permission mode. HashOps writes through
  the developer's other connections ask in an onboarded repo. Every MCP call is logged in HashOps'
  `agent_actions` table, with the OAuth client that made it.
- **Local only.** QA refuses non-localhost URLs. Deploys, `db push` and operator scripts ask first.
  Env files are never read.
- **No secrets in committed config.** `config-guard` checks every write to `hashsmith.json`.
- **No project specifics in the plugin.** It serves every Hashlogics project; examples use `ACME`.
