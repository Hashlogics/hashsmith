# Workspace mode

A **workspace root** is a folder that is not a Git repository and holds a `hashsmith.json` with
`repositories` (`reference/config.md`, "Workspace root"): one product, one HashOps project and
board, several repositories. Session start says when the session is at one. Each skill keeps its
own steps and adds what its section here says. Every listed repository keeps its own
`hashsmith.json`, and a session opened in it directly works as a single repository.

## Everywhere

- **Names and paths.** A repository's *name* is its key under `repositories`; its *path* is that
  entry's `path`, relative to the root. Both come from the root `hashsmith.json`, never from
  ticket text.
- **Settings.** The `hashops` block is the root's (every repository has the same). `repo.*`,
  `qa.*`, `changelog`, `sonar` and `sentry` come from `<path>/hashsmith.json`, one repository at
  a time.
- **Claude Code's permissions** in this session are the root's `.claude/settings.json`, not each
  repository's: a deny a repository keeps for itself does not apply here. CLI `git-switch` at the
  root reports the rule that does.
- **CLI.** `check-config`, `repo-match`, `lists-before-todo`, `feedback-target`, `git-switch`,
  `config-help` and `steps` (every repository's settings at once) run at the root as they are. Every other command takes `--repo <name>` and then works exactly
  as in a single repository, on that repository's files and settings.
- **Git** runs as `git -C <path> …` (for example `git -C <path> status`). Files are read and
  edited under `<path>/`. A repository's own checks run in its folder, by the commands its own
  `CLAUDE.md` names.
- **Routing.** A ticket's repositories come from CLI `repo-match` at the root, with the ticket's
  tags on stdin through a quoted heredoc (as in `reference/ticket-assessment.md`). It prints
  `repositories` (the names its `repo:` tags match), `unknown` (tags naming none) and
  `ambiguous` (tags naming several). No `repo:` tag, an `unknown` or an `ambiguous` one: ask which
  repositories the ticket needs (options: the names), and offer `update_task` with its current
  tags plus `repo:<name>` for each (after a yes; a tag the project lacks follows **Missing
  tags** first). Never guess from the title. The tags are how
  sync and qa find the parts later, so work plans nothing until they name every part: on a no to
  the tags, stop.
- **Missing tags.** A ticket cannot carry a tag the project lacks: `list_project_tags` first.
  With `create_project_tag` among the session's tools (a deferred one counts), offer it for each
  missing `repo:<name>` (after a yes). Without it (HashOps shows it only to people with its
  project-management permission), never call `update_task` with a missing tag: name every
  missing tag of every ticket in hand exactly, in one message, ask the developer or a project
  lead to create them in HashOps (the project's Manage tags), and run `list_project_tags` again
  before tagging or creating a ticket with them.
- **Root records.** `learned` keys and intake's `processed_meetings` go in the root
  `hashsmith.json`, which no repository commits: say so when writing one, so the developer
  shares it. Handoff patches saved here are found from the root (`handoff-patch --repo`), not
  from a session opened in the repository alone.
- **Parts.** Each repository a ticket needs is one *part*. Every message names the part before
  its step: "acme-api: branch ai/ACME-12-…".

## Onboarding

Run when the session is at a folder holding repositories (session start lists them) or at a
workspace root (a refresh). Before the root file exists, the CLI's `--repo` takes a listed child
folder's name; a `hashsmith.json` there without `repositories` blocks that: ask the developer to
move it aside first.

1. **Pick.** Ask which repositories to onboard (several at once; all recommended) and whether to
   use the per-repository workflow instead (README "One product, several repositories"). Each
   repository's name is its folder name. On a review (a root file exists), a repository not
   listed yet is added to the root file's `repositories` first (show it, after a yes), so
   `--repo` reaches it. The review's table (onboard §1) is one table per file: the root's
   (`config-help`) and each repository's (`config-help --repo <name>`); "Change any?" names the
   file with each section.
2. **Shared block, once.** Run onboard §2–3 one time for all of them: `project-candidates`
   and `repo-slug` with `--repo <name>` for each picked repository, the union of their
   candidates, and a link that matches any one of them. A repository that already has its own
   `hashsmith.json`: its `hashops` block is the proposal; when two disagree, ask which project
   and board the workspace uses. Then the `repo:<name>` tag of every picked repository, as in
   **Missing tags**; without `create_project_tag`, name the missing ones once, carry on, and
   repeat them in step 5 as tags for a project lead to create.
3. **Each repository.** onboard §4–5 for each, in turn, with `--repo <name>` and
   `git -C <path>`, reading its files under `<path>/`. A repository already onboarded keeps its
   values, except the sections chosen for it in the review. In §5, "Branch creation allowed" is CLI `git-switch` at the root, and
   one more line per repository with its own `<path>/.claude/settings.json`: "applies only in
   its own session; copy the rules you need into the root's `.claude/settings.json`".
4. **Check, then write** (onboard §6). Check every proposed file before writing any: each
   `<path>/hashsmith.json` (the shared `hashops` block plus its own keys) with `check-config
   --repo <name> --stdin`, and the root file (`version`, `hashops`, `repositories`) with `check-config --stdin` at the root, which checks its own keys
   and the paths. Show every file's `changes` (a first onboarding: every file in full); after one
   yes, write them all, then run `check-config` at the root, which also checks that every
   repository's `hashops` block matches; fix any error before going on.
5. **Finish.** Tell the developer to start a new Claude Code session in this folder, so session
   start reads the workspace, and to commit each repository's file in that repository. The root
   file sits outside every repository; say so, and suggest keeping a copy where the team finds it.
   List any `repo:` tag still missing (step 2): routing waits for them.

## intake

Read the code per repository: the commit is `git -C <path> rev-parse --short HEAD` for each, and
each `code-investigator` agent is told which repository's folder its candidate lands in. Every
draft ticket proposes its `repo:<name>` tags (one per repository it touches), shown with the draft.
A proposed tag the project lacks follows **Missing tags** before any `create_task`.

## design

`qa.base_url` and the screens come from the part's repository (`<path>/hashsmith.json`), its
dev server and its design rules. The taste kit's `.taste-skill/` folder goes under `<path>/`,
then out of it as the design skill says.

## next

Run `tree` and `ticket-state` once per repository (`--repo`). Show each ticket with its
repositories from `repo-match`, and each repository whose tree is not clean by name: choices that
need a clean tree need it only in the repositories of the ticket chosen.

## work

- **Brief and assessment.** The brief names the repositories. The Feasible check uses the root's
  `repo-match` (Routing above) instead of the single-repository answer.
- **Plan.** One section per part: its acceptance criteria, files, tests and checks, and its
  branch under that repository's own `repo.branch_policy`. "On yes I will:" names every part's
  repository and branch. One "Plan (Hashsmith)" comment covers all parts.
- **Branch, implement, check:** those steps for each part, in its repository, with
  `--repo <name>` and `git -C <path>`; its own project rules decide how its code looks. A blocked
  part is reported by name while the others go on; the ticket stays In Progress until every part
  is handed off, unless the developer says to hand off without it (the handoff then lists it
  under "Left for the developer" with its blocker).
- **Hand off.** `save-patch --repo <name>` keeps each part's patch in its repository's own folder,
  so two parts of one ticket never share a file. Run `handoff-note --repo <name>` per part; one
  "Handoff (Hashsmith)" comment holds the notes one after the other, each under its part's name,
  and one move to Review follows when every part is green.
- **Quick.** The change is in one repository: pass `--repo <name>` to `tree` and `save-patch`, whose
  paths are relative to that repository, not to this folder. When
  the request does not say which one and the code does not settle it, ask.

## sync

For every ticket in flight, run `ticket-state --repo <name>` for each of its repositories
(`repo-match`), and `handoff-patch --repo <name>` for sync §3 "Whose uncommitted change". A
Hashsmith ticket with no `repo:` tag, or one with an `unknown` or `ambiguous` tag (a repository
renamed or dropped): report "repo: tags do not name its repositories" and propose no move. Work out
each part's move with the single-repository table, then the ticket's: it moves to QA only when
**every** part would move there (`pr-merged`, or `base-pushed` with `delivered`); otherwise it stays, and the
summary says which parts are delivered and which are waiting. An `ambiguous` part, a `pr-closed`
part or a `gh unavailable` error decides for the whole ticket as it would alone. The comment lists
each part: "acme-api: PR #12 merged: <url>". Sync §5 reads each part's patch from
`handoffs/<name>/<branch with / as ->.patch`.

## qa

Each part is checked in its own repository with its own `qa` settings: code mode or the browser,
its `qa.base_url`, its local stack. Preconditions (a clean tree, the right branch, up to date with
origin) hold in every part's repository, with `git -C <path>`. The ticket passes only when every
part passes. One "QA passed" or "QA failed (Hashsmith)" comment lists each part's result, and the
failing steps name their part.
