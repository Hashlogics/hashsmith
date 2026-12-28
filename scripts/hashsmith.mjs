#!/usr/bin/env node
// The Hashsmith CLI: the deterministic parts of the skills, so they never rest on the model's
// reading of a URL, a settings file or a git state. Runs at the repo's top level from any subfolder;
// prints one JSON line (steps prints text).
// The session-start hook gives skills this file's absolute path.
//
//   repo-slug            origin and the link URLs (a JSON array on stdin) as slugs, and which match
//   project-candidates   the projects (list_my_projects rows, a JSON array on stdin) named like this repo, best first
//   lists-before-todo    the board's active lists before To Do (get_board's lists on stdin), not mapped in hashsmith.json
//   repo-match           a ticket's repo:<name> tags (its tags on stdin) against this repo's names
//   env-keys             .env.example key names that .env / .env.local lack (names only, never values)
//   secret-scan          where files hold something shaped like a live secret, and the env files git knows (never a value)
//   git-switch           how .claude/settings(.local).json treat `git switch`
//   check-config         validate hashsmith.json (exit 1 when invalid); --stdin: proposed content instead, with
//                        the changes it makes (key: old → new)
//   tree                 working-tree state and current branch
//   branch-keys [NAME]   the ticket keys an ai/* branch name carries (default: the checked-out branch), this project's and others'
//   ticket-state KEY...  each ticket's ai/* branch (local or on origin) and PR, mapped to the design §4 states;
//                        with no branch, commits carrying the key on repo.base_branch (base-pushed / base-local)
//   handoff-patch KEY... each ticket's newest saved base- or other-branch patch under ~/.hashsmith, and its branch
//   steps SKILL          the steps that apply to this project's settings, as plain text (--speed quick|normal|careful)
//   branch-name KEY...   a new ai/* branch name for these tickets (the title on stdin)
//   save-patch KEY...    the change as a patch under ~/.hashsmith (--exclude PATH: not this change's);
//                        --quick -- PATH...: just these files, with the risk check
//   risk-paths           whether a patch on stdin touches a risky area or is large
//   commit-command -- PATH...  the exact command that commits these files (the message on stdin); it commits nothing
//   git-commit           how the project's and the developer's own Claude Code settings treat `git add` and `git commit`
//   handoff-note KEY...  the handoff comment from facts on stdin (reference/handoff-template.md)
//   feedback-target      the Hashsmith feedback board, list and tags, and the plugin version (exit 1 when invalid)
//   changelog            how this project keeps its changelog: stored in hashsmith.json, else detected (names only)
//   changelog-check TYPE the commit type's changelog heading, and what the patch on stdin does to the changelog
//   config-show          the settings a developer can change, as a short table in plain words (text)
//   config-help          every hashsmith.json key (scripts/config-keys.mjs) with this project's value and its source;
//                        --schema prints hashsmith.json's JSON Schema
//
// At a workspace root (a hashsmith.json with `repositories`, docs/plans/2026-11-05-workspace-repositories.md),
// `--repo <name>` runs any command inside that listed repository, on its own hashsmith.json. Without it
// only check-config (the whole workspace), repo-match (a ticket's tags → repository names),
// lists-before-todo, feedback-target, git-switch (the root's own settings), config-help
// (the root file's) run there; the rest
// fail and list the names. Before onboarding, in a plain folder, --repo names a child repository.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isEnvFile } from "../hooks/env-guard.mjs";
import { isMain, relativeFolder, REPO_NAME } from "../hooks/lib.mjs";
import { CONFIG_KEYS, configSchema, KNOWN_KEYS, RETIRED_KEYS, TOPICS } from "./config-keys.mjs";
import { branchName, buildPatch, handoffNote, riskPaths } from "./handoff.mjs";
import { MAX_BYTES, secretScan, secretsIn } from "./secrets.mjs";
import { PLANS, SPEEDS, stepsText } from "./steps.mjs";

// Hosts whose repos are always owner/repo, so anything after that is a web page within the repo.
const TWO_SEGMENT = new Set(["github.com", "bitbucket.org"]);

/** host/path/to/repo, lowercased, from any git or web URL of a repository; null when unparsable or
 *  when the host is an SSH alias (no dot), which names no real host. */
export function repoSlug(url) {
  const s = String(url ?? "").trim();
  const m =
    /^[\w.-]+@([\w.-]+):\/?(\S+)$/.exec(s) ?? // git@host:owner/repo.git
    /^(?:https?|ssh|git):\/\/(?:[^@/\s]+@)?([\w.-]+)(?::\d+)?\/([^\s?#]+)/.exec(s);
  if (!m) return null;
  const host = m[1].toLowerCase().replace(/^www\./, "");
  if (!host.includes(".")) return null;
  let parts = m[2].split("/-/")[0].split("/").filter(Boolean); // GitLab web pages sit after /-/
  if (TWO_SEGMENT.has(host)) parts = parts.slice(0, 2);
  if (parts.length < 2) return null;
  parts[parts.length - 1] = parts.at(-1).replace(/\.git$/i, "");
  return `${host}/${parts.join("/")}`.toLowerCase();
}

/** The links that point at the same repo as the origin; never a match on an unparsable origin. */
export function repoMatches(originUrl, links) {
  const origin = repoSlug(originUrl);
  return origin ? links.filter(l => repoSlug(l) === origin) : [];
}

const plainName = s => (typeof s === "string" ? s.toLowerCase().replace(/[^a-z0-9]/g, "") : "");

/** What a project of this repo would be called: the folder name and the origin's repo name,
 *  lowercased with everything but letters and digits removed, without duplicates. */
export function repoProbes(dirName, originUrl) {
  // An SSH host alias (github-work:org/repo.git) has no usable host, but still names the repo.
  const repo = repoSlug(originUrl)?.split("/").at(-1) ?? String(originUrl ?? "").split(/[/:]/).at(-1).replace(/\.git$/i, "");
  return [...new Set([plainName(dirName), plainName(repo)])].filter(Boolean);
}

/** A ticket's repo:<name> tags against this repo's probes (design §10, one product in several
 *  repositories). match: true when one names this repo, false when they all name others, null
 *  when the ticket names no repository. others: the names that are not this repo. */
export function repoMatch(tags, probes) {
  const repos = repoTags(tags);
  const mine = name => probes.includes(plainName(name));
  return { repos, match: repos.length === 0 ? null : repos.some(mine), others: repos.filter(r => !mine(r)) };
}

/** The names in a ticket's repo:<name> tags, as written. */
const repoTags = tags =>
  (Array.isArray(tags) ? tags : [])
    .map(t => (typeof t === "string" ? /^\s*repo\s*:\s*(\S.*?)\s*$/i.exec(t)?.[1] : null))
    .filter(Boolean);

/** A ticket's repo:<name> tags against a workspace's repositories ({name: probes}): the
 *  repositories they name, in the workspace file's order, the tag names that match none, and those
 *  that match several (one repository's key is another's folder or origin name: ask). */
export function workspaceRoute(tags, probes) {
  const repos = repoTags(tags);
  const names = Object.keys(probes);
  const hits = r => names.filter(name => probes[name].includes(plainName(r)));
  return {
    repos,
    repositories: names.filter(name => repos.some(r => hits(r).includes(name))),
    unknown: repos.filter(r => hits(r).length === 0),
    ambiguous: repos.filter(r => hits(r).length > 1),
  };
}

/** `--repo <name>` anywhere in the arguments, at most once; the rest stay in order. */
export function parseRepoFlag(args) {
  const rest = [];
  let repo = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] !== "--repo") {
      rest.push(args[i]);
      continue;
    }
    if (repo !== null) return { error: "Pass --repo once." };
    const value = args[i + 1];
    if (value === undefined || value.startsWith("--")) return { error: "--repo needs a repository name from the workspace's hashsmith.json." };
    repo = value;
    i++;
  }
  return { repo, args: rest };
}

/** The tags array from stdin: the array itself, or get_task's result around it; null otherwise. */
export function tagsFrom(input) {
  const tags = Array.isArray(input) ? input : (input?.result?.tags ?? input?.tags);
  return Array.isArray(tags) ? tags : null;
}

const CANDIDATE_MAX = 5;
const PARTIAL_MIN = 4; // "app" or "ops" would sit inside half the workspace's names

/** The projects (list_my_projects rows) whose name or key is a probe, then those whose name
 *  contains a probe or sits inside one (the shorter side 4+ characters), closest first; at most 5. */
export function projectCandidates(projects, probes) {
  if (!Array.isArray(projects)) return [];
  const ranked = [];
  for (const p of projects) {
    if (!p || typeof p.id !== "string" || typeof p.name !== "string") continue;
    const name = plainName(p.name);
    const key = plainName(p.key);
    let best = null;
    for (const probe of probes) {
      if (name === probe || (key && key === probe)) best = 0;
      else if (name && Math.min(name.length, probe.length) >= PARTIAL_MIN && (name.includes(probe) || probe.includes(name)))
        best = Math.min(best ?? Infinity, Math.abs(name.length - probe.length));
    }
    if (best !== null) ranked.push({ row: { id: p.id, name: p.name, key: p.key ?? null, match: best === 0 ? "exact" : "partial" }, best });
  }
  return ranked
    .sort((a, b) => a.best - b.best) // stable: equals keep list_my_projects order
    .slice(0, CANDIDATE_MAX)
    .map(r => r.row);
}

// The lists a team keeps tickets in before they are ready (Backlog, Icebox, Ideas: any name): the
// active lists that come before To Do in board order (get_board sorts by position), leaving out
// the ones hashsmith.json maps. next reads them, so an empty To Do is not mistaken for no work.
// HashOps list types are active, done and closed; a list without a type counts as active.
export function listsBeforeTodo(lists, mapped) {
  const todo = mapped?.todo;
  if (typeof todo !== "string" || !todo) return { error: "hashops.lists.todo is missing from hashsmith.json" };
  if (!Array.isArray(lists)) return { error: "stdin must be get_board's lists: a JSON array, or the board with its lists" };
  const rows = lists.filter(l => typeof l?.id === "string" && typeof l?.name === "string");
  const at = rows.findIndex(l => l.id === todo);
  if (at === -1) return { error: "The To Do list in hashsmith.json is not on this board: run /hashsmith:onboard to refresh the ids" };
  const known = new Set(Object.values(mapped));
  const active = l => l.type == null || l.type === "active";
  return { lists: rows.slice(0, at).filter(l => active(l) && !known.has(l.id)).map(({ id, name }) => ({ id, name })) };
}

/** Names of the KEY= lines in an env file. Comments, blank lines and `# KEY=` are skipped. */
export function envKeyNames(text) {
  return String(text ?? "")
    .split(/\r?\n/)
    .map(l => /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(l)?.[1])
    .filter(Boolean);
}

/** Keys the example names that none of the env files define, sorted. */
export function missingEnvKeys(example, envs) {
  const defined = new Set(envs.flatMap(envKeyNames));
  return [...new Set(envKeyNames(example))].filter(k => !defined.has(k)).sort();
}

/** How a settings object treats `git switch`: deny wins over ask, ask over allow. */
export function gitSwitchRule(settings) {
  const p = settings?.permissions ?? {};
  const has = list => Array.isArray(list) && list.some(r => String(r).startsWith("Bash(git switch"));
  for (const rule of ["deny", "ask", "allow"]) if (has(p[rule])) return rule;
  return "none";
}

/** The same for committing, which runs `git commit`, and `git add` for new files: the stricter of
 *  the two. A rule for all of git counts too. */
export function gitCommitRule(settings) {
  const p = settings?.permissions ?? {};
  const has = list => Array.isArray(list) && list.some(r => /^Bash\(git(( |:)\*)?\)$|^Bash\(git (add|commit)\b/.test(String(r)));
  return ["deny", "ask", "allow"].find(rule => has(p[rule])) ?? "none";
}

// Key names and allowed values come from the one table (scripts/config-keys.mjs, HSM-30).
const keyRow = key => CONFIG_KEYS.find(r => r.key === key);
// Formats too, so hashsmith.schema.json and check-config can never disagree on one.
const pattern = key => new RegExp(keyRow(key).schema.pattern);
const UUID = pattern("hashops.project_id");
const LIST_ID = pattern("hashops.lists.todo"); // a UUID or ""
const PROJECT_KEY = pattern("hashops.project_key");
const BASE_URL = pattern("qa.base_url"); // "" or a local URL
const CHANGELOG_PATH = pattern("changelog.path");
const MEETING = keyRow("intake.processed_meetings").schema.items.properties;
const DAY = new RegExp(MEETING.on.pattern);
const TICKET = new RegExp(MEETING.tickets.items.pattern);
const LEARNED_NAME = keyRow("learned.<name>").names;
const allowed = key => (keyRow(key).empty ? [...keyRow(key).values, ""] : keyRow(key).values);
const topKeys = file => [...new Set(CONFIG_KEYS.filter(r => r.files.includes(file)).map(r => r.key.split(".")[0]))];
const TOP = topKeys("repository");
// A workspace file holds what its repositories share; each repository's own file holds the rest.
const WORKSPACE_TOP = topKeys("workspace");
const REPO_ONLY = TOP.filter(k => !WORKSPACE_TOP.includes(k));
const CHANGELOG_MODES = allowed("changelog.mode");
const QA_MODES = allowed("qa.mode");
const BRANCH_POLICIES = allowed("repo.branch_policy");
const COMMITS = allowed("repo.commits");
const LISTS = CONFIG_KEYS.filter(r => r.key.startsWith("hashops.lists.")).map(r => r.key.split(".")[2]);
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const isStr = v => typeof v === "string";
// A name from the file, in an error: quoted, escaped and short, so it reads as data.
// Invisible format and control characters (bidi overrides, zero-width) are escaped too, so a name reads as it is.
const visible = text => text.replace(/[\p{Cf}\p{Cc}]/gu, ch => `\\u${ch.codePointAt(0).toString(16).padStart(4, "0")}`);
const capped = text => (text.length > 60 ? `${text.slice(0, 57)}…` : text);
const named = s => visible(JSON.stringify(capped(s)));
const andList = xs => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : `${xs[0]}`);

/** Edits between two names, a swap of neighbours counting as one (optimal string alignment). */
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

/** The candidate a misspelled name most likely meant (HSM-38), or null. Case aside, a name of
 *  two characters must match exactly, up to seven may be one edit off, longer ones two. */
export function closestKey(name, candidates) {
  const a = String(name).toLowerCase();
  let best = null;
  let bestDistance = Infinity;
  for (const c of candidates) {
    const b = c.toLowerCase();
    const limit = b.length <= 2 ? 0 : b.length <= 7 ? 1 : 2;
    if (Math.abs(a.length - b.length) > limit) continue;
    const d = editDistance(a, b);
    if (d <= limit && d < bestDistance) [best, bestDistance] = [c, d];
  }
  return best;
}

const didYouMean = near => (near ? `; did you mean ${named(near)}?` : ".");

/** Keys the table does not know, in every section with no message of its own (the file itself,
 *  repositories' entries have theirs), each with the absent key it most likely
 *  meant (`meant`, a full path) when one is close. */
const OWN_MESSAGE = new Set(["", "repositories.<name>"]);
function unknownKeys(c, tops) {
  const out = [];
  const visit = (v, path, label) => {
    if (Array.isArray(v) && KNOWN_KEYS[`${path}[]`]) v.forEach((item, i) => visit(item, `${path}[]`, `${label}[${i}]`));
    const known = KNOWN_KEYS[path];
    if (!known || !isObj(v)) return;
    for (const [k, x] of Object.entries(v)) {
      const at = label ? `${label}.${k}` : k;
      if (known.includes("<name>")) visit(x, `${path}.<name>`, at);
      else if (known.includes(k) && (path || tops.includes(k))) visit(x, path ? `${path}.${k}` : k, at);
      else if (!OWN_MESSAGE.has(path)) {
        const near = closestKey(k, known.filter(n => !(n in v)));
        out.push({ message: `Unknown key ${named(at)}${didYouMean(near && `${label}.${near}`)}`, meant: near && `${label}.${near}` });
      }
    }
  };
  visit(c, "", "");
  return out;
}

// An error is about a key when its subject (the first word) is that key, or the entry holding it
// (a learned entry's or a meeting's shape); errors about its other keys still show.
const isAbout = (message, key) => {
  const subject = message.split(" ")[0];
  return subject === key || subject === key.replace(/(\.[^.[\]]+|\[\d+\])$/, "");
};

const parses = text => {
  try {
    JSON.parse(text);
    return null;
  } catch (err) {
    return String(err?.message ?? err);
  }
};
const lineAt = (text, i) => text.slice(0, i).split("\n").length;
const CONFLICT_MARKER = /^(<{7}|={7}|>{7}|\|{7})(\s|$)/;

/** Where a file stops being JSON (HSM-38), as the rest of a sentence about it ("is not valid JSON
 *  at line 3, column 5"), or null when it parses. Merge-conflict markers are named by line. Never
 *  quotes the file's text: the engine's message can hold a piece of it, so only its position is
 *  used; when it gives none, the first bad character is found by parsing ever longer prefixes. */
export function jsonProblem(text) {
  const message = parses(text);
  if (message === null) return null;
  const markers = text.split("\n").flatMap((l, i) => (CONFLICT_MARKER.test(l) ? [i + 1] : []));
  if (markers.length) return `has merge-conflict markers at ${markers.length > 1 ? "lines" : "line"} ${andList(markers)}: resolve the conflict`;
  if (!text.trim()) return "is empty";
  let index = Number(/at position (\d+)/.exec(message)?.[1] ?? NaN);
  if (Number.isNaN(index) && /^Unexpected token/.test(message)) {
    // The shortest prefix that fails the same way ends at the bad character.
    const bad = n => /^Unexpected token/.test(parses(text.slice(0, n)) ?? "");
    let [lo, hi] = [1, text.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (bad(mid)) hi = mid;
      else lo = mid + 1;
    }
    index = lo - 1;
  }
  if (!Number.isNaN(index)) return `is not valid JSON at line ${lineAt(text, index)}, column ${index - text.lastIndexOf("\n", index - 1)}`;
  if (/end of JSON input/.test(message)) return `is not valid JSON: it ends early, at line ${lineAt(text, text.trimEnd().length - 1)} (an unclosed { or [?)`;
  return "is not valid JSON";
}

/** Hashsmith keeps no board here (board.mode off): the project's tickets live somewhere else. */
export const boardOff = c => isObj(c) && isObj(c.board) && c.board.mode === "off";

/** hashsmith.json shape errors (design §5, reference/config.md); [] means valid. */
export function checkConfig(c) {
  if (!isObj(c)) return ["hashsmith.json must be a JSON object."];
  const workspace = "repositories" in c;
  const tops = workspace ? WORKSPACE_TOP : TOP;
  const unknown = [];
  for (const k of Object.keys(c))
    if (k in RETIRED_KEYS) continue; // read and ignored; retiredNotices says so
    else if (workspace && REPO_ONLY.includes(k)) unknown.push({ message: `${k} belongs in each repository's own hashsmith.json, not the workspace file.` });
    else if (!tops.includes(k)) {
      const near = closestKey(k, tops.filter(t => !(t in c)));
      unknown.push({ message: `Unknown top-level key ${named(k)}${didYouMean(near)}`, meant: near });
    }
  unknown.push(...unknownKeys(c, tops));
  const e = [];
  if (c.version !== 1) e.push("version must be 1.");

  // With the board off, the hashops block may be missing, or kept for later: then it is checked.
  const h = c.hashops;
  if (h === undefined && boardOff(c) && !workspace) {
    // nothing to check
  } else if (!isObj(h)) e.push("hashops is required.");
  else {
    if (!UUID.test(h.project_id ?? "")) e.push("hashops.project_id must be a UUID.");
    if (!UUID.test(h.board_id ?? "")) e.push("hashops.board_id must be a UUID.");
    if (!PROJECT_KEY.test(h.project_key ?? "")) e.push("hashops.project_key must be upper-case letters and digits (e.g. HOPS).");
    if (!isObj(h.lists)) e.push("hashops.lists is required.");
    else {
      const keys = Object.keys(h.lists);
      for (const k of LISTS) if (!keys.includes(k)) e.push(`hashops.lists.${k} is missing (use "" to look it up).`);
      for (const k of keys) if (LISTS.includes(k) && !LIST_ID.test(h.lists[k])) e.push(`hashops.lists.${k} must be a UUID or "".`);
    }
    if (!isStr(h.ai_tag) || !h.ai_tag.trim()) e.push("hashops.ai_tag must be a non-empty string.");
  }

  if (workspace) e.push(...repositoriesErrors(c.repositories));
  else e.push(...repoSettingsErrors(c));
  e.push(...sharedErrors(c));
  // A misspelled key gives one error: its suggestion, not also "missing" for the key it meant.
  const meant = unknown.map(u => u.meant).filter(Boolean);
  return [...unknown.map(u => u.message), ...e.filter(m => !meant.some(k => isAbout(m, k)))];
}

// A relative folder inside the workspace on paper (hooks/lib.mjs); symlinks are checked on disk.
const relativePath = relativeFolder;

/** The workspace file's repositories map: name → {path}, nothing else, no path twice. */
function repositoriesErrors(r) {
  if (!isObj(r) || !Object.keys(r).length) return ["repositories must be an object of name → {path}, with at least one repository."];
  const e = [];
  const seen = new Map();
  for (const [name, v] of Object.entries(r)) {
    if (!REPO_NAME.test(name)) e.push(`repositories key ${named(name)} must be letters, digits, ".", "_" or "-", starting with a letter or digit.`);
    else if (!isObj(v) || Object.keys(v).some(k => k !== "path")) e.push(`repositories.${name} must be {path}; its settings live in its own hashsmith.json.`);
    else if (!relativePath(v.path)) e.push(`repositories.${name}.path must be a relative folder inside the workspace, like "acme-api".`);
    else if (seen.has(v.path)) e.push(`repositories.${name}.path is also ${seen.get(v.path)}'s.`);
    else seen.set(v.path, name);
  }
  return e;
}

/** The keys only a single repository's file holds. */
function repoSettingsErrors(c) {
  const e = [];
  if (c.board !== undefined && !(isObj(c.board) && allowed("board.mode").includes(c.board.mode))) e.push('board.mode must be "hashops" or "off".');
  if (c.repo !== undefined && !(isObj(c.repo) && isStr(c.repo.base_branch) && c.repo.base_branch.trim()))
    e.push("repo.base_branch must be a non-empty string.");
  // How work and qa pick a branch (design §6 work): managed ai/* branches, the checked-out one, or ask.
  if (isObj(c.repo) && "branch_policy" in c.repo && !BRANCH_POLICIES.includes(c.repo.branch_policy))
    e.push('repo.branch_policy must be "managed", "current", "confirm" or "" (managed).');
  if (isObj(c.repo) && "commits" in c.repo && !COMMITS.includes(c.repo.commits)) e.push('repo.commits must be "ask", "never" or "" (ask).');
  // QA and design screenshots run only against a local app (design §6 qa).
  if (c.qa !== undefined && !(isObj(c.qa) && isStr(c.qa.base_url) && BASE_URL.test(c.qa.base_url)))
    e.push('qa.base_url must be "" or a local URL (http://localhost:<port> or http://127.0.0.1:<port>).');
  // How qa verifies: in the browser, or by code and tests for a project with no web UI; "" asks.
  if (isObj(c.qa) && "mode" in c.qa && !QA_MODES.includes(c.qa.mode))
    e.push('qa.mode must be "browser", "code" or "".');
  if (c.sonar !== undefined && !(isObj(c.sonar) && isStr(c.sonar.project_key))) e.push("sonar.project_key must be a string.");
  if (c.sentry !== undefined && !(isObj(c.sentry) && isStr(c.sentry.project))) e.push("sentry.project must be a string.");
  // A Markdown file at the repo root only: entries are written there, and sync leaves it out of
  // its working-tree match, so it must never be a project file or leave the repo.
  const log = c.changelog;
  if (log !== undefined && !isObj(log)) e.push('changelog must be {mode: "write" | "commits" | "off", path: a .md file at the repo root}.');
  else if (log !== undefined) {
    if (!CHANGELOG_MODES.includes(log.mode)) e.push('changelog.mode must be "write", "commits" or "off".');
    if (!(isStr(log.path) && CHANGELOG_PATH.test(log.path))) e.push('changelog.path must be a .md file at the repo root, like "CHANGELOG.md".');
  }
  return e;
}

/** The keys both a repository's file and a workspace file may hold. */
function sharedErrors(c) {
  const e = [];
  if (c.intake !== undefined) {
    const meetings = c.intake?.processed_meetings;
    if (!isObj(c.intake) || (meetings !== undefined && !Array.isArray(meetings))) e.push("intake.processed_meetings must be an array.");
    else
      (meetings ?? []).forEach((m, i) => {
        const ok =
          isObj(m) &&
          isStr(m.id) &&
          DAY.test(m.on ?? "") &&
          Array.isArray(m.tickets) &&
          m.tickets.every(t => TICKET.test(t)) &&
          (m.note === undefined || isStr(m.note));
        if (!ok) e.push(`intake.processed_meetings[${i}] must be {id, on: YYYY-MM-DD, tickets: ["KEY-12"], note?}.`);
      });
  }

  if (c.learned !== undefined) {
    if (!isObj(c.learned)) e.push("learned must be an object.");
    else
      for (const [k, v] of Object.entries(c.learned)) {
        if (!LEARNED_NAME.test(k)) e.push(`learned key ${named(k)} must be snake_case.`);
        else if (!(isObj(v) && "value" in v && isStr(v.why) && isStr(v.source) && DAY.test(v.added ?? "")))
          e.push(`learned.${k} must be {value, why, source, added: YYYY-MM-DD}.`);
      }
  }
  return e;
}

/** One line per key the file still holds that Hashsmith no longer reads. */
export const retiredNotices = c => (isObj(c) ? Object.keys(RETIRED_KEYS).filter(k => k in c).map(k => `${k} is no longer used: ${RETIRED_KEYS[k]}`) : []);

/** What writing `after` over `before` changes (HSM-39), one `key: old → new` line per value: changed
 *  ones in `after`'s order, then removed ones. Arrays compare whole; `(none)` marks a missing value.
 *  `before` is the parsed file there now (null when missing or unreadable). Values are capped and
 *  escaped, as in errors. */
export function configChanges(before, after) {
  const leaves = (v, at, out) => {
    if (isObj(v)) for (const [k, x] of Object.entries(v)) leaves(x, at ? `${at}.${k}` : k, out);
    else out.set(at, v);
    return out;
  };
  const show = v => (v === undefined ? "(none)" : visible(capped(JSON.stringify(v))));
  const old = leaves(isObj(before) && !before.__invalid ? before : {}, "", new Map());
  const now = leaves(after, "", new Map());
  const line = (k, a, b) => `${visible(k)}: ${show(a)} → ${show(b)}`;
  return [
    ...[...now].filter(([k, v]) => JSON.stringify(old.get(k)) !== JSON.stringify(v)).map(([k, v]) => line(k, old.get(k), v)),
    ...[...old].filter(([k]) => !now.has(k)).map(([k, v]) => line(k, v, undefined)),
  ];
}

/** The stored value at a table key; a `<name>` segment gives a map of name → the rest. */
function storedAt(obj, parts) {
  if (!parts.length) return obj;
  if (!isObj(obj)) return undefined;
  const [part, ...rest] = parts;
  if (part !== "<name>") return storedAt(obj[part], rest);
  const out = Object.fromEntries(Object.entries(obj).map(([name, v]) => [name, storedAt(v, rest)]).filter(([, v]) => v !== undefined));
  return Object.keys(out).length ? out : undefined;
}

/** What config-help prints (HSM-30): every key of this kind of file from the table, with this
 *  project's value and its source (team: hashsmith.json; default; unset: looked up or asked when
 *  needed), the learned keys, check-config's verdict, the essential keys (version, hashops) that are
 *  missing and the retired keys still there. `config` is the parsed file (null when missing). */
export function configHelp(config) {
  const found = config !== null && config !== undefined && !config.__invalid;
  const c = found && isObj(config) ? config : {};
  const file = "repositories" in c ? "workspace" : "repository";
  const missing = [];
  const keys = CONFIG_KEYS.filter(r => r.files.includes(file)).map(r => {
    const stored = storedAt(c, r.key.split("."));
    const blank = stored === undefined || stored === "";
    if (r.essential && r.required && !(boardOff(c) && r.key.startsWith("hashops.")) && (stored === undefined || (stored === "" && !r.empty))) missing.push(r.key);
    let at;
    if (!blank) at = { value: r.key === "learned.<name>" ? Object.keys(stored) : stored, source: "team" };
    else if (r.default !== null) at = { value: r.default, source: "default" };
    else at = { value: stored ?? null, source: "unset" };
    const { key, values, default: def, unset, about, onboard } = r;
    return { key, section: key.split(".")[0], values, ...(r.choices ? { choices: r.choices } : {}), empty: !!r.empty, default: def, when_unset: unset ?? null, onboard, about, ...at };
  });
  let errors;
  if (!found) errors = [config?.__invalid ? `hashsmith.json ${config.problem ?? "is not valid JSON"}.` : "hashsmith.json not found."];
  else errors = checkConfig(config);
  const learned = isObj(c.learned) ? Object.entries(c.learned).map(([key, v]) => ({ ...(isObj(v) ? v : { value: v }), key })) : [];
  return { found, file, ok: errors.length === 0, errors, missing, keys, learned, notices: retiredNotices(c) };
}

/** What config-show prints: one line per thing a developer can change, in plain words, with the other
 *  choices beside it. Everything else (ids, records) is one closing line. Text, ready to show. */
export function configShow(config) {
  const help = configHelp(config);
  const cell = v => visible(capped(String(v))).replaceAll("|", "\\|").replaceAll("`", "'");
  const row = key => help.keys.find(k => k.key === key);
  const out = [];
  if (!help.found) return `${cell(help.errors[0])} Run /hashsmith:onboard to set this project up.`;
  const off = boardOff(config);
  if (help.file === "workspace") {
    const repos = Object.keys(isObj(config.repositories) ? config.repositories : {}).map(cell);
    out.push(`This is a workspace of ${repos.length} repositories (${repos.join(", ")}). Each has its own settings: name one to see them.`);
  } else {
    out.push("Settings for this project, shared by everyone who works on it (hashsmith.json):", "");
    out.push("| | Now | You can also choose |", "| --- | --- | --- |");
    for (const t of TOPICS) {
      const [main, ...more] = t.keys.map(row);
      const known = main.choices && Object.hasOwn(main.choices, main.value);
      let now = known ? main.choices[main.value] : main.source === "unset" ? (main.choices ? "not chosen yet: you are asked when it matters" : "not set: found when needed") : cell(main.value);
      const base = more[0]?.source === "team" ? cell(more[0].value) : null;
      if (t.id === "tickets" && !off) now += ` (${cell(row("hashops.project_key")?.value ?? "not set")})`;
      if (t.id === "branches" && base && main.value !== "current") now += `, cut from ${base}`;
      if (t.id === "qa" && base && main.value !== "code") now += `: ${base}`;
      if (t.id === "changelog" && base && main.value === "write") now += ` in ${base}`;
      const others = Object.entries(main.choices ?? {}).filter(([v]) => v !== main.value).map(([, text]) => text);
      out.push(`| **${t.title}** | ${now} | ${others.join(" · ") || "—"} |`);
    }
  }
  if (help.learned.length) out.push("", `Remembered about this project: ${help.learned.map(l => cell(l.key)).join(", ")}.`);
  if (help.errors.length) out.push("", "Needs fixing:", ...help.errors.map(m => `- ${m}`));
  if (help.notices.length) out.push("", ...help.notices.map(m => `Note: ${m}`));
  return out.join("\n");
}

/** A valid workspace file against what is on disk for each repository (children: name →
 *  {inside, git, dir, config}): each path stays inside the workspace and holds its own Git
 *  repository (no two names for one folder) whose hashsmith.json is valid, is not a workspace,
 *  and has the workspace's hashops block. `files: false` checks the paths only (a proposed root
 *  file, HSM-39: its repositories' files are checked on their own before the write). */
export function checkWorkspace(c, children, { files = true } = {}) {
  const e = [];
  const seen = new Map();
  for (const [name, { path }] of Object.entries(c.repositories)) {
    const child = children[name];
    const file = `${path}/hashsmith.json`;
    const twin = child?.dir ? seen.get(child.dir) : undefined;
    if (child?.dir && !twin) seen.set(child.dir, name);
    if (!child?.inside) e.push(`repositories.${name}.path must stay inside the workspace (symlinks followed).`);
    else if (twin) e.push(`repositories.${name}.path is the same repository as ${twin}'s.`);
    else if (!child.git) e.push(`repositories.${name}: ${path} is not a Git repository.`);
    else if (!files) continue;
    else if (child.config === null || child.config === undefined) e.push(`${file} not found: onboard that repository first.`);
    else if (child.config.__invalid) e.push(`${file} ${child.config.problem ?? "is not valid JSON"}.`);
    else if (isObj(child.config) && "repositories" in child.config) e.push(`${file} is a workspace file; workspaces do not nest.`);
    else {
      const own = checkConfig(child.config);
      if (own.length) {
        e.push(...own.map(m => `${file}: ${m}`));
        continue;
      }
      if (boardOff(child.config)) {
        e.push(`${file}: board.mode "off" does not work in a workspace, whose repositories share one HashOps board.`);
        continue;
      }
      const [mine, shared] = [child.config.hashops, c.hashops];
      for (const k of ["project_id", "project_key", "board_id", "ai_tag"])
        if (mine[k] !== shared[k]) e.push(`${file}: hashops.${k} differs from the workspace's.`);
      for (const k of LISTS) if (mine.lists[k] !== shared.lists[k]) e.push(`${file}: hashops.lists.${k} differs from the workspace's.`);
    }
  }
  return e;
}

/** Where /hashsmith:feedback files its tickets (hooks/feedback-board.json) and the plugin version
 *  the report names (design §12). Upper-cases the key; errors name each bad field. */
export function feedbackTarget(board, plugin) {
  if (!isObj(board)) return { ok: false, errors: ["hooks/feedback-board.json is missing or not a JSON object."] };
  const e = [];
  for (const k of ["project_id", "board_id", "list_id"]) if (!UUID.test(board[k] ?? "")) e.push(`feedback-board.json ${k} must be a UUID.`);
  if (!/^[A-Za-z0-9]+$/.test(board.project_key ?? "")) e.push("feedback-board.json project_key must be letters and digits.");
  if (!Array.isArray(board.tags) || !board.tags.length || !board.tags.every(t => isStr(t) && t.trim()))
    e.push("feedback-board.json tags must be a non-empty array of tag names.");
  if (!isStr(board.duplicate_tag) || !board.duplicate_tag.trim()) e.push("feedback-board.json duplicate_tag must be a tag name.");
  if (!/^\d+\.\d+\.\d+$/.test(plugin?.version ?? "")) e.push("plugin.json version must be x.y.z.");
  if (e.length) return { ok: false, errors: e };
  const { project_id, board_id, list_id, tags, duplicate_tag } = board;
  return { ok: true, version: plugin.version, project_id, board_id, project_key: board.project_key.toUpperCase(), list_id, tags, duplicate_tag };
}

// Tools that own the changelog: built from commits, or from changeset files (the handoff then gives
// the developer the line for their changeset). Hashsmith writes no line (reference/changelog.md).
// release-it alone writes none: its changelog plugins show up as conventional-changelog, or as a
// kept file (keep-a-changelog), which is write mode.
const GENERATOR_FILES = [
  ["release-please", /^(release-please-config\.json|\.release-please-manifest\.json)$/i],
  ["changesets", /^\.changeset$/],
  ["semantic-release", /^(\.releaserc(\.(json|ya?ml|js|cjs|mjs))?|release\.config\.(js|cjs|mjs))$/i],
  ["standard-version", /^\.versionrc(\.(json|js|cjs))?$/i],
  ["git-cliff", /^cliff\.toml$/i],
  ["auto-changelog", /^\.auto-changelog$/i],
];
// Their package and action names, in package.json dependencies and scripts or in a workflow.
const GENERATOR_NAMES = [
  ["release-please", /\brelease-please\b/i],
  ["changesets", /@changesets\/cli|changesets\/action|\bchangeset (?:version|publish)\b/i],
  ["semantic-release", /\bsemantic-release\b/i],
  ["commit-and-tag-version", /\bcommit-and-tag-version\b/i],
  ["standard-version", /\bstandard-version\b/i],
  // The tool itself, not packages named after it (a commitlint preset such as conventional-changelog-conventionalcommits).
  ["conventional-changelog", /(?<![\w-])(?:conventional-changelog(?:-cli|-action)?|@release-it\/conventional-changelog)(?![\w-])/i],
  ["git-cliff", /\bgit-cliff\b/i],
  ["auto-changelog", /\bauto-changelog\b/i],
];
// package.json keys these tools read their config from ("release" is semantic-release's).
const GENERATOR_KEYS = [
  ["semantic-release", "release"],
  ["commit-and-tag-version", "commit-and-tag-version"],
  ["standard-version", "standard-version"],
  ["auto-changelog", "auto-changelog"],
];
const CHANGELOG_FILES = ["changelog.md", "changes.md", "history.md"];

/** The changelog tooling in a repo, from package.json (it names the tool most exactly), its root
 *  listing and workflow texts: the first generator found, and the root changelog file as it is
 *  spelled on disk. Names only. */
export function changelogDetect({ names = [], packageJson = null, workflows = [] }) {
  let generator = null;
  if (isObj(packageJson) && !packageJson.__invalid) {
    const deps = [packageJson.dependencies, packageJson.devDependencies].flatMap(d => (isObj(d) ? Object.keys(d) : []));
    const scripts = isObj(packageJson.scripts) ? Object.values(packageJson.scripts).filter(isStr) : [];
    const text = [...deps, ...scripts].join("\n");
    generator =
      GENERATOR_NAMES.find(([, re]) => re.test(text))?.[0] ?? GENERATOR_KEYS.find(([, key]) => isObj(packageJson[key]))?.[0] ?? null; // a config object, not any value
  }
  if (!generator) generator = GENERATOR_FILES.find(([, re]) => names.some(n => re.test(n)))?.[0] ?? null;
  if (!generator) generator = GENERATOR_NAMES.find(([, re]) => workflows.some(w => re.test(String(w))))?.[0] ?? null;
  const file = CHANGELOG_FILES.map(f => names.find(n => n.toLowerCase() === f)).find(Boolean) ?? null;
  return { generator, file };
}

/** The changelog mode to use from the stored key and what the repo shows (design §5): off and
 *  every stored value stand, except write once a generator appears (stale counts as empty).
 *  `changed` means "write this to hashsmith.json"; `ask` means nothing is stored or found. */
export function changelogDecision(stored, detected) {
  const generator = detected?.generator ?? null;
  if (stored?.mode === "off") return { mode: "off", path: stored.path, generator: null, ask: false, changed: false };
  if (stored?.mode === "write" && generator) return { mode: "commits", path: stored.path, generator, ask: false, changed: true };
  if (stored?.mode === "write" || stored?.mode === "commits") return { mode: stored.mode, path: stored.path, generator, ask: false, changed: false };
  const path = detected?.file ?? "CHANGELOG.md";
  if (generator) return { mode: "commits", path, generator, ask: false, changed: true };
  if (detected?.file) return { mode: "write", path, generator: null, ask: false, changed: true };
  return { mode: null, path, generator: null, ask: true, changed: false };
}

const COMMIT_TYPES = ["feat", "fix", "perf", "refactor", "docs", "test", "chore", "build", "ci", "style", "revert"];
const ENTRY_HEADINGS = { feat: "Added", fix: "Fixed", perf: "Improved" };

// Standards and names that look like ticket keys but belong in a user's sentence.
const NOT_TICKETS = new Set(["UTF", "ISO", "SHA", "RFC", "COVID", "ES", "IPV", "MP", "WCAG", "GPT", "PS", "HTTP", "TLS"]);
// A date written out with a year ("5 November 2026", "Nov 2026", "November 5, 2026"); a month word
// with no year ("March fixes") is not one.
const MONTH =
  "(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\\b\\.?";
const WRITTEN_DATE = new RegExp(`\\b${MONTH}\\s+(?:\\d{1,2},?\\s+)?\\d{4}\\b|\\b\\d{1,2}\\s+${MONTH}\\s+\\d{4}\\b`, "i");

/** The lines a unified diff adds to and removes from one root file, hunk bodies only. The file is
 *  read from the ---/+++ lines, with or without a one-letter prefix (a/, b/, c/, w/ or none), so a
 *  developer's diff.noprefix or diff.mnemonicPrefix does not hide it. */
export function patchLines(patch, path) {
  const added = [];
  const addedAt = []; // each added line's 1-based line number in the new file, from the @@ headers
  const removed = [];
  let inFile = false;
  let inHunk = false;
  let at = null;
  const isPath = name => name === path || name === `${name[0]}/${path}`;
  for (const line of String(patch ?? "").split("\n")) {
    if (line.startsWith("diff --git ")) inFile = inHunk = false;
    else if (!inHunk && /^(---|\+\+\+) /.test(line)) inFile ||= isPath(line.slice(4).replace(/\t.*$/, ""));
    else if (line.startsWith("@@")) {
      inHunk = true;
      const m = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(line);
      at = m ? Number(m[1]) : null;
    } else if (inFile && inHunk && line.startsWith("+")) {
      added.push(line.slice(1));
      addedAt.push(at);
      if (at !== null) at++;
    } else if (inFile && inHunk && line.startsWith("-")) removed.push(line.slice(1));
    else if (inHunk && line.startsWith(" ") && at !== null) at++;
  }
  return { added, addedAt, removed };
}

// The Unreleased section of the changelog on disk, as [start, end) line indexes, or null. Its
// heading may be #, ## or ###; it ends at the next heading of the same level or higher.
function unreleasedRange(lines) {
  const start = lines.findIndex(l => /^#{1,3}\s+\[?unreleased\b/i.test(l));
  if (start === -1) return null;
  const level = /^#+/.exec(lines[start])[0].length;
  const next = lines.findIndex((l, i) => i > start && new RegExp(`^#{1,${level}}\\s`).test(l));
  return [start, next === -1 ? lines.length : next];
}

/** Whether a commit type needs a changelog entry, and what a patch does wrong in the changelog:
 *  entries are for end users, and releases (version headings) belong to the project.
 *  key: the project's ticket key (flag only it when known); fileText: the changelog on disk, to
 *  check that new entries sit under Unreleased. */
export function changelogCheck(type, patch, path, { key = null, fileText = null } = {}) {
  if (!COMMIT_TYPES.includes(type)) return { error: `commit type must be one of ${COMMIT_TYPES.join(", ")}` };
  const heading = ENTRY_HEADINGS[type] ?? null;
  const { added, addedAt, removed } = patchLines(patch, path);
  const problems = [];
  for (const line of added) {
    const text = line.replace(/https?:\/\/\S+/g, ""); // a link for users is fine
    const own = typeof key === "string" && /^[A-Za-z0-9]+$/.test(key) ? key.toUpperCase() : null;
    const keys = [...text.matchAll(/(?<![A-Za-z0-9-])([A-Za-z][A-Za-z0-9]*)-\d+(?![\w-])/g)];
    const found = own ? keys.find(m => m[1].toUpperCase() === own) : keys.find(m => /^[A-Z][A-Z0-9]*$/.test(m[1]) && !NOT_TICKETS.has(m[1]));
    if (found) problems.push(`an added line carries the ticket key ${found[0]}; entries are for users`);
    const files = text.match(/[\w@.-]+\/[\w@./-]*\.[A-Za-z0-9]{1,8}\b|\b[\w.-]+\.(?:m?[jt]sx?|json|md|css|html|sql|py|rb|go|ya?ml|toml|sh)\b/g) ?? [];
    if (files.some(f => !/^[A-Z][a-z]+\.js$/.test(f))) problems.push("an added line names a file name; describe what the user sees instead");
    if (/`[^`]+`/.test(text)) problems.push("an added line has a code span; entries are plain English");
    // A release heading names a version, a date or a release; Unreleased and "## Added" are fine.
    if (/^#{1,6}\s/.test(line) && !/unreleased/i.test(line) && (/\bv?\d+\.\d+|\b\d{4}-\d{2}-\d{2}\b|\bversion\b|\brelease\b/i.test(line) || WRITTEN_DATE.test(line)))
      problems.push("an added line is a release heading; releases belong to the project's own process");
  }
  for (const line of removed)
    if (/^#{1,6}\s|^\[[^\]]+\]:\s/.test(line)) problems.push("the patch removes a section heading or its link reference; never rename or drop one");
  // Placement: every added entry line must sit under Unreleased in the file as it is now.
  if (typeof fileText === "string") {
    const lines = fileText.split("\n");
    const range = unreleasedRange(lines);
    const isEntry = l => l.trim() && !/^#{1,6}\s|^\[[^\]]+\]:\s/.test(l);
    const within = i => range && i > range[0] && i < range[1];
    // By the hunk's line number when the file on disk still has that line there; else by its text.
    const inside = (l, n) => (n !== null && lines[n - 1] === l ? within(n - 1) : lines.some((f, i) => f === l && within(i)));
    if (added.some((l, k) => isEntry(l) && !inside(l, addedAt[k])))
      problems.push("an added changelog line sits outside the Unreleased section; entries go under Unreleased");
  }
  const pkg = patchLines(patch, "package.json");
  if ([...pkg.added, ...pkg.removed].some(l => /^\s*"version"\s*:/.test(l)))
    problems.push("the patch changes the version field in package.json; versions belong to the project's own process");
  return { needs_entry: heading !== null, heading, missing_entry: heading !== null && !added.some(l => l.trim() && !/^#{1,6}\s|^\[[^\]]+\]:\s/.test(l)), problems };
}

/** The ai/* branches carrying this ticket key in their leading key segment: ai/KEY-12-KEY-15-slug
 *  carries KEY-12 and KEY-15; ai/KEY-3-fix-KEY-12-x carries only KEY-3; KEY-1 never matches KEY-12. */
export function branchesForKey(branches, key) {
  return branches.filter(b => branchKeys(b).includes(key));
}

/** The ticket keys an ai/* branch name carries in its leading key segment, in order. */
export function branchKeys(branch) {
  const lead = /^ai\/((?:[A-Z0-9]+-\d+(?:-|$))+)/.exec(branch ?? "")?.[1] ?? "";
  return [...lead.matchAll(/([A-Z0-9]+-\d+)/g)].map(m => m[1]);
}

/** Design §4: a ticket's state from its branch and PR. A PR merged somewhere other than `base` (a
 *  stacked PR) has not delivered the ticket yet. */
export function ticketState(pr, branch, base = null) {
  if (pr?.state === "OPEN") return "pr-open";
  if (pr?.state === "MERGED") return base && pr.baseRefName && pr.baseRefName !== base ? "pr-merged-elsewhere" : "pr-merged";
  if (pr?.state === "CLOSED") return "pr-closed";
  return branch ? "review" : "no-branch";
}

/** ai/* branch names from local branches and origin's remote-tracking ones, once each. */
export function aiBranches(local, remote) {
  const names = [...local, ...remote.filter(r => r.startsWith("origin/")).map(r => r.slice("origin/".length))];
  return [...new Set(names.filter(n => n.startsWith("ai/")))];
}

// Furthest along first: a merged or open PR beats a branch without one, which beats a closed PR.
const RANK = { "pr-merged": 5, "pr-open": 4, "pr-merged-elsewhere": 3, review: 2, "pr-closed": 1 };

/** One ticket's state from all its branches ({branch, pr}); several branches are flagged ambiguous. */
export function ticketStateFor(entries, base = null) {
  if (entries.length === 0) return { branch: null, pr: null, state: "no-branch", ambiguous: false };
  const ranked = entries.map(e => ({ branch: e.branch, pr: e.pr ?? null, state: ticketState(e.pr, e.branch, base), ...("local" in e ? { local: e.local } : {}) }));
  const best = ranked.reduce((a, b) => (RANK[b.state] > RANK[a.state] ? b : a));
  return entries.length > 1 ? { ...best, ambiguous: true, branches: ranked } : { ...best, ambiguous: false };
}

/** Drops each merged branch that a newer branch replaces: a QA failure after the merge starts a new
 *  branch from the base, so the new one holds the old one's merge commit (`contains(sha, branch)`).
 *  An abandoned attempt cut before the merge does not, and stays ambiguous. */
export function withoutSuperseded(entries, contains) {
  const merged = e => e.pr?.state === "MERGED";
  return entries.filter(e => !(merged(e) && e.pr.mergeCommit?.oid && entries.some(o => o !== e && o.pr?.mergeCommit?.oid !== e.pr.mergeCommit.oid && contains(e.pr.mergeCommit.oid, o.branch))));
}

/** A merged PR against the base branch's own commits for the key: work committed straight to the
 *  base after the merge (a QA failure fixed there) replaces it, and a revert pushed after it is
 *  flagged. The PR's own commits, squashed or not, are never newer than its merge. A commit that only
 *  mentions the key replaces nothing. A PR merged into another branch (a stacked one) is delivered
 *  once its work is on the base. */
export function afterMerge(branchState, baseState) {
  if (branchState?.ambiguous || !baseState?.base) return branchState;
  if (branchState?.state === "pr-merged-elsewhere") return baseState.state === "base-pushed" ? baseState : branchState;
  if (branchState?.state !== "pr-merged") return branchState;
  const { base } = baseState;
  if (base.reverted === "pushed") return { ...branchState, reverted: "pushed" };
  const oid = branchState.pr.mergeCommit?.oid ?? "";
  const merged = Date.parse(branchState.pr.mergedAt ?? "");
  const newer = (sha, at) => !!sha && !oid.startsWith(sha) && Date.parse(at ?? "") > merged + 60_000;
  const [sha, at] = baseState.state === "base-local" ? [base.local_delivers && base.local, base.local_at] : [base.delivered, base.delivered_at];
  return newer(sha, at) ? baseState : branchState;
}

/** Does this subject say the commit is the ticket's own work, not a mention of it? The commit message
 *  handoff-note writes ends in "(ACME-12)", a squash merge adds "(#41)", and GitHub's merge commit
 *  names the ai/* branch. */
export function delivers(subject, key) {
  const keys = /\(([A-Za-z0-9]+-\d+(?:,\s*[A-Za-z0-9]+-\d+)*)\)(?:\s*\(#\d+\))*\s*$/.exec(subject)?.[1].split(/,\s*/) ?? [];
  const merged = /^Merge pull request #\d+ from [^\s/]+\/(ai\/\S+)/.exec(subject)?.[1];
  return [...keys, ...branchKeys(merged)].some(k => k.toUpperCase() === key.toUpperCase());
}

/** {sha, at} of the commits whose subject or body carries the key, newest first, from
 *  `git log --format=%h%x1f%cI%x1f%s%x1f%b%x1e`. HSM-1 never matches HSM-12 or XHSM-1; case is
 *  ignored. Commit text is untrusted: a record whose sha is not hex is dropped, so a message
 *  carrying the separators can never put its own text where a sha goes. */
export function commitsForKey(log, key) {
  if (!/^[A-Za-z0-9]+-\d+$/.test(String(key ?? ""))) return [];
  const re = new RegExp(`(?<![A-Za-z0-9])${key}(?!\\d)`, "i");
  return String(log ?? "")
    .split("\x1e")
    .map(r => r.replace(/^\s+/, "").split("\x1f"))
    .filter(([sha, , subject = "", body = ""]) => /^[0-9a-f]{4,40}$/.test(sha ?? "") && re.test(`${subject}\n${body}`))
    // A revert undoes the ticket's work: it is kept, flagged, so a newer revert can cancel delivery.
    // A revert is git's `Revert "…"` subject (GitHub's revert PRs use it too) or a conventional
    // `revert:` type; a plain "Revert button colours" is a change. A revert of a revert (older
    // git's name for a reapply) delivers it again: an odd number of nested `Revert "` reverts.
    .map(([sha, at, subject = ""]) => {
      const s = subject.trim();
      const lead = /^(?:revert\s+")*/i.exec(s)[0];
      // A conventional `revert:` inside the quotes is one more level: git's revert of it reapplies.
      const levels = (lead.match(/revert/gi) ?? []).length + (/^revert(?:\([^)]*\))?!?:/i.test(s.slice(lead.length)) ? 1 : 0);
      const revert = levels % 2 === 1;
      return { sha, at: at ?? null, ...(revert ? { revert: true } : delivers(s, key) ? { delivers: true } : {}) };
    });
}

// The commits that still deliver the ticket, newest first: those newer than its newest revert.
// A revert newer than all of them leaves none, and `reverted` says why.
function delivering(commits) {
  const i = commits.findIndex(c => c.revert);
  return { live: (i === -1 ? commits : commits.slice(0, i)).map(({ sha, at, delivers }) => ({ sha, at, delivers })), reverted: i === 0 };
}

/** A key with no ai/* branch, from commits carrying it on origin/<base> and on the local <base>
 *  (newest first): base-pushed when origin has the newest one, base-local when only the local base
 *  has it, otherwise no-branch (design §4). A revert newer than the ticket's commits cancels them;
 *  `base.reverted` says where: "pushed" (on origin) or "local" (only on the local base, unpushed). `pushed_commits` lists every pushed one still delivering, oldest first.
 *  `delivered`: the newest pushed one that is the ticket's own work (`delivers`), absent when they all
 *  only mention the key, so sync asks; `local_delivers`: the same of the newest local one. No base
 *  branch in the config: `base: null`, so nobody reads "not found" into "not searched". */
export function baseStateFor(base, pushedAll, localAll) {
  const none = { branch: null, pr: null, state: "no-branch", ambiguous: false };
  if (!base) return { ...none, base: null };
  const p = delivering(pushedAll);
  const l = delivering(localAll);
  const pushed = p.live;
  const local = l.live;
  // The newest commit decides: a local fix newer than anything pushed is not delivered yet. A local
  // commit origin already has (then reverted there) is not unpushed: the local base is only behind.
  const own = pushed.find(c => c.delivers);
  const unpushed = local.length && !pushedAll.some(p => p.sha === local[0].sha);
  const state = unpushed ? "base-local" : pushed.length ? "base-pushed" : "no-branch";
  return {
    ...none,
    state,
    base: {
      branch: base,
      pushed: pushed[0]?.sha ?? null,
      pushed_at: pushed[0]?.at ?? null,
      local: local[0]?.sha ?? null,
      local_at: local[0]?.at ?? null,
      pushed_commits: pushed.map(c => c.sha).reverse(), // oldest first: the ticket's code, for qa's code mode
      ...(own ? { delivered: own.sha, delivered_at: own.at } : {}),
      ...(unpushed && local[0].delivers ? { local_delivers: true } : {}),
      ...(p.reverted ? { reverted: "pushed" } : l.reverted && !pushedAll.some(c => c.sha === localAll[0].sha) ? { reverted: "local" } : {}),
    },
  };
}

/** An ai/* branch with no PR hides no base-branch work: when the branch holds no work of its own
 *  (`tip.ahead`: its commits not on origin/<base>, local or origin copy, is 0; and it is not checked
 *  out with uncommitted changes, `tip.dirty`) and was cut before the pushed commit carrying the key
 *  (`tip.contains`: that commit is in neither copy), that commit wins. The work is then base-branch
 *  work: `branch` is null, and the leftover branch is `stale_branch`. A branch with its own commits,
 *  a waiting uncommitted handoff on it, one cut after the commit, or an unknown tip stays, so a
 *  teammate's "fix seen while testing ACME-22" on the base never replaces live work. */
export function withBase(branchState, baseState, tip) {
  if (branchState?.state !== "review" || branchState.ambiguous || baseState?.state !== "base-pushed") return branchState;
  if (tip?.ahead !== 0 || tip.dirty !== false || tip.contains !== false) return branchState;
  return { ...baseState, stale_branch: branchState.branch };
}

/** What withBase needs to know about an ai/* branch, from `git` (args → trimmed output; throws on
 *  failure): `ahead`, its commits not on origin/<base> in its local or origin copy; `dirty`, checked
 *  out with uncommitted changes; `contains`, the pushed commit carrying the key (`pushed`, a hex sha)
 *  is already in a copy, so the branch was cut after it. Unknown: null. */
export function branchTip(git, base, branch, pushed) {
  try {
    if (!base || !branch || !/^[0-9a-f]{4,40}$/.test(pushed ?? "")) return null;
    const dirty = git(["branch", "--show-current"]) === branch && git(["status", "--porcelain", "-z"]).length > 0;
    let ahead = 0;
    let contains = false;
    for (const ref of [`refs/heads/${branch}`, `refs/remotes/origin/${branch}`]) {
      if (!git(["for-each-ref", "--format=%(refname:short)", ref])) continue;
      ahead = Math.max(ahead, Number(git(["rev-list", "--count", `refs/remotes/origin/${base}..${ref}`, "--"])));
      // Commits reachable from the pushed one but not from the copy: none means the copy holds it.
      if (Number(git(["rev-list", "--count", `${ref}..${pushed}`, "--"])) === 0) contains = true;
    }
    return Number.isFinite(ahead) ? { ahead, dirty, contains } : null;
  } catch {
    return null;
  }
}

/** The ticket's newest saved patch from base- or other-branch work, `<branch with / as ->-<KEY>.patch`
 *  in the handoffs folder (`names`: [{name, mtimeMs}]), whatever branch is checked out; ai/* branch
 *  patches (named after the branch, `ai-<KEY-n>-…`) are not this kind. `current`: made on `branch`;
 *  `on_base`: made on `base` (repo.base_branch), compared the way the name writes it (`/` as `-`). */
export function handoffPatch(names, key, branch, base) {
  if (!/^[A-Za-z0-9]+-\d+$/.test(String(key ?? ""))) return null;
  const suffix = `-${key}.patch`;
  const hit = names
    .filter(f => f.name.endsWith(suffix) && f.name.length > suffix.length && !/^ai-[A-Za-z0-9]+-\d+-/.test(f.name))
    .sort((a, b) => b.mtimeMs - a.mtimeMs)[0];
  if (!hit) return null;
  const prefix = hit.name.slice(0, -suffix.length);
  const dashed = name => String(name ?? "").replaceAll("/", "-");
  return { file: hit.name, branch: prefix, current: dashed(branch) === prefix, on_base: Boolean(base) && dashed(base) === prefix };
}

/** `git status --porcelain -z` → clean flag and the changed paths, exactly as on disk. */
export function treeState(porcelainZ) {
  const entries = String(porcelainZ ?? "").split("\0");
  const files = [];
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].length < 4) continue;
    files.push(entries[i].slice(3));
    if (/^[RC]/.test(entries[i])) i++; // a rename or copy is followed by its old path
  }
  return { clean: files.length === 0, files };
}

// ---- CLI -----------------------------------------------------------------------------------------

const raw = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const sh = (cmd, args) => raw(cmd, args).trim();
// A long history's file list is larger than execFileSync's 1 MB default.
const gitPaths = args =>
  execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 512 * 1024 * 1024 })
    .split("\0")
    .map(p => p.trim())
    .filter(Boolean);
/** A regular text file's content; null for a symlink (it may point at an env file), a large or a binary file. */
const plainText = path => {
  try {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size > MAX_BYTES) return null;
    const text = readFileSync(path, "utf8");
    return text.includes("\0") ? null : text;
  } catch {
    return null;
  }
};
const tryRead = path => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
};
const tryJson = path => {
  const text = tryRead(path);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { __invalid: true, problem: jsonProblem(text) };
  }
};
// The repo's top folder, so a command run from a subfolder still reads the root's files.
const repoTop = () => {
  try {
    return sh("git", ["rev-parse", "--show-toplevel"]);
  } catch {
    return process.cwd(); // not a git repo: the folder it runs in
  }
};
const tryList = dir => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};
const originOf = dir => {
  try {
    return sh("git", ["-C", dir, "config", "--get", "remote.origin.url"]);
  } catch {
    return null; // no origin remote
  }
};

// ---- Workspace roots -----------------------------------------------------------------------------

/** The workspace file in `dir` itself (never a parent's: no walking up), or null. */
const workspaceAt = dir => {
  const c = tryJson(join(dir, "hashsmith.json"));
  return isObj(c) && !c.__invalid && "repositories" in c ? c : null;
};

/** The top folder of the Git repository holding `dir` (git walks up), or null. */
const gitTop = dir => {
  try {
    return realpathSync.native(sh("git", ["-C", dir, "rev-parse", "--show-toplevel"]));
  } catch {
    return null;
  }
};

/** A listed path on disk: inside the workspace after following symlinks, and the top of a Git
 *  repository of its own (a bare or broken .git would let git walk up into an outer repository).
 *  A path that does not exist is inside on paper and not a repository. */
const workspaceChild = (root, path) => {
  const rootReal = realpathSync.native(root);
  let real;
  try {
    real = realpathSync.native(join(root, path));
  } catch {
    return { inside: true, git: false, dir: null };
  }
  const inside = real.startsWith(rootReal + sep);
  return { inside, git: inside && existsSync(join(real, ".git")) && gitTop(real) === real, dir: real };
};

/** The folder `--repo <name>` names: a listed key with a valid path to a repository inside. */
const resolveRepository = (root, c, name) => {
  const repos = isObj(c.repositories) ? c.repositories : {};
  const names = Object.keys(repos);
  if (!REPO_NAME.test(name) || !Object.hasOwn(repos, name))
    return { error: `No repository "${name}" in the workspace's hashsmith.json.`, repositories: names };
  const path = repos[name]?.path;
  const child = relativePath(path) ? workspaceChild(root, path) : null;
  if (!child?.inside || !child.git) return { error: `repositories.${name} is not a Git repository inside the workspace: run check-config.` };
  return { dir: child.dir };
};

const stdinText = () => (process.stdin.isTTY ? "" : readFileSync(0, "utf8"));
/** Proposed content from stdin (HSM-39): the parsed value, or where it stops being JSON. */
const stdinProposed = () => {
  const text = stdinText();
  try {
    return JSON.parse(text);
  } catch {
    return { __invalid: true, problem: jsonProblem(text) };
  }
};
const verdict = (errors, extra = {}) => (errors.length ? { ok: false, errors, ...extra } : { ok: true, ...extra });
/** A workspace root's proposed file (HSM-39): its own keys and its repositories' paths. Each
 *  repository's own file is checked with --repo before the write, and the whole workspace by
 *  check-config after it. */
const checkProposedWorkspace = (root, c) => {
  let errors = isObj(c) && "repositories" in c ? checkConfig(c) : ["A workspace root's hashsmith.json lists its repositories."];
  if (gitTop(root)) errors.push("A workspace root must not be inside a Git repository; it is a plain folder holding them.");
  if (!errors.length) {
    const children = Object.fromEntries(Object.entries(c.repositories).map(([name, { path }]) => [name, workspaceChild(root, path)]));
    errors = checkWorkspace(c, children, { files: false });
  }
  return verdict(errors, { changes: configChanges(tryJson(join(root, "hashsmith.json")), c) });
};

const stdinJson = () => {
  const input = process.stdin.isTTY ? "" : readFileSync(0, "utf8").trim();
  try {
    return JSON.parse(input);
  } catch {
    return undefined;
  }
};

/** Before a workspace is onboarded: `--repo <folder>` names a direct child folder (no "/") that is a
 *  Git repository of its own, inside the folder after following symlinks. */
const bootstrapRepository = (root, name) => {
  const child = REPO_NAME.test(name) && !name.includes("/") ? workspaceChild(root, name) : null;
  if (!child?.inside || !child.git) return { error: `No repository "${name}" here: before onboarding, --repo takes a child folder that is a Git repository of its own.` };
  return { dir: child.dir };
};

/** The repository --repo routed this run to, so per-repository files (handoff patches) stay apart. */
let routedRepo = null;
let routedRoot = null; // the workspace root --repo was used from

/** What runs at a workspace root without --repo; everything else needs a repository. */
const WORKSPACE_COMMANDS = {
  "check-config": (args, root, c) => {
    if (args.includes("--stdin")) {
      const proposed = stdinProposed();
      if (proposed?.__invalid) return verdict([`Proposed content ${proposed.problem ?? "is not valid JSON"}.`]);
      return isObj(proposed) ? checkProposedWorkspace(root, proposed) : verdict(["Proposed content must be a JSON object."]);
    }
    let errors = checkConfig(c);
    // Inside a repository, session-start would take the session for that one repository.
    if (gitTop(root)) errors.push("A workspace root must not be inside a Git repository; it is a plain folder holding them.");
    if (!errors.length) {
      const children = {};
      for (const [name, { path }] of Object.entries(c.repositories)) {
        const child = workspaceChild(root, path);
        children[name] = { ...child, config: child.git ? tryJson(join(child.dir, "hashsmith.json")) : null };
      }
      errors = checkWorkspace(c, children);
    }
    return errors.length ? { ok: false, errors } : { ok: true };
  },
  // Tags come from HashOps: stdin only. Each repository answers to its key and to its folder and
  // origin names, as repo-match does in a single repository.
  // Every listed repository has its own settings; the workspace's guide comes on top.
  steps: (args, root, c) => {
    const repositories = Object.keys(isObj(c.repositories) ? c.repositories : {}).flatMap(name => {
      const at = resolveRepository(root, c, name);
      return at.error ? [] : [{ name, ...stepSettings(tryJson(join(at.dir, "hashsmith.json"))) }];
    });
    if (!repositories.length) return { error: "no usable repository in the workspace file: run check-config" };
    return stepsFor(args, repositories, true);
  },
  "repo-match": (_args, root, c) => {
    const tags = tagsFrom(stdinJson());
    if (!tags) return { error: "stdin must be the ticket's tags: a JSON array, or get_task's result" };
    const probes = {};
    for (const [name, entry] of Object.entries(isObj(c.repositories) ? c.repositories : {})) {
      const child = relativePath(entry?.path) ? workspaceChild(root, entry.path) : null;
      const own = child?.git ? repoProbes(basename(child.dir), originOf(child.dir)) : [];
      // The listed folder's name too, when it is a symlink to a folder named otherwise.
      probes[name] = [...new Set([plainName(name), plainName(basename(entry?.path ?? "")), ...own])].filter(Boolean);
    }
    return { workspace: true, ...workspaceRoute(tags, probes) };
  },
};

const COMMANDS = {
  // Link URLs come from HashOps, where any lead can store one: read them from stdin, never argv,
  // so no URL is ever on a shell command line.
  "repo-slug": () => {
    const originUrl = originOf(".");
    const input = process.stdin.isTTY ? "" : readFileSync(0, "utf8").trim();
    const links = input ? JSON.parse(input) : [];
    return { origin: repoSlug(originUrl), matches: repoMatches(originUrl, links), slugs: Object.fromEntries(links.map(u => [u, repoSlug(u)])) };
  },
  // Project names come from HashOps too: stdin only, like the link URLs.
  "project-candidates": () => {
    const originUrl = originOf(".");
    const top = repoTop();
    const input = process.stdin.isTTY ? "" : readFileSync(0, "utf8").trim();
    let projects;
    try {
      projects = JSON.parse(input || "[]");
    } catch {
      projects = null;
    }
    // A wrong shape would quietly give no candidates, and onboarding would read every project.
    if (!Array.isArray(projects)) return { error: "stdin must be a JSON array of list_my_projects rows" };
    const probes = repoProbes(basename(top), originUrl);
    return { probes, candidates: projectCandidates(projects, probes) };
  },
  // Tags come from HashOps too (anyone on the board can add one): stdin only.
  "repo-match": () => {
    const originUrl = originOf(".");
    const tags = tagsFrom(stdinJson());
    if (!tags) return { error: "stdin must be the ticket's tags: a JSON array, or get_task's result" };
    const probes = repoProbes(basename(repoTop()), originUrl);
    return { probes, ...repoMatch(tags, probes) };
  },
  // List names come from HashOps too: stdin only. Takes the lists array, or the board around it.
  "lists-before-todo": () => {
    const input = process.stdin.isTTY ? "" : readFileSync(0, "utf8").trim();
    let board;
    try {
      board = JSON.parse(input);
    } catch {
      return { error: "stdin must be get_board's lists: a JSON array, or the board with its lists" };
    }
    const lists = Array.isArray(board) ? board : (board?.result?.lists ?? board?.lists);
    return listsBeforeTodo(lists, tryJson("hashsmith.json")?.hashops?.lists); // run at the repo top, or the workspace root
  },
  "env-keys": () => {
    const example = tryRead(".env.example");
    const envs = [".env", ".env.local"].map(tryRead).filter(t => t !== null);
    return { example: example !== null, missing: example === null ? [] : missingEnvKeys(example, envs) };
  },
  // Paths, lines and kinds only: a found secret must not reach the session (security).
  "secret-scan": () => {
    const list = (...flags) => gitPaths(["ls-files", "-z", ...flags]);
    let committed = null;
    try {
      if (sh("git", ["rev-parse", "--is-shallow-repository"]) === "false") committed = gitPaths(["log", "--all", "--diff-filter=A", "--name-only", "--format=", "-z"]);
    } catch {
      // no readable history: reported as null, never as "none"
    }
    return secretScan({ tracked: list(), untracked: list("--others", "--exclude-standard"), committed, read: plainText });
  },
  "git-switch": () => {
    const rules = [".claude/settings.json", ".claude/settings.local.json"].map(p => gitSwitchRule(tryJson(p)));
    return { rule: ["deny", "ask", "allow"].find(r => rules.includes(r)) ?? "none" };
  },
  "git-commit": () => commitRule(["."]),
  "commit-command": commitCommand,
  // --stdin checks proposed content and lists what it changes, before anything is written (HSM-39);
  "check-config": args => {
    const stdin = args.includes("--stdin");
    const c = stdin ? stdinProposed() : tryJson("hashsmith.json");
    if (stdin && !isObj(c)) return { ok: false, errors: ["Proposed content must be a JSON object."] };
    if (c === null) return { ok: false, errors: ["hashsmith.json not found at the repo root."] };
    if (c.__invalid) return { ok: false, errors: [`${stdin ? "Proposed content" : "hashsmith.json"} ${c.problem ?? "is not valid JSON"}.`] };
    // Before a workspace is onboarded, its root is a plain folder: the proposed root file is checked here.
    if (stdin && isObj(c) && "repositories" in c && !gitTop(process.cwd())) return checkProposedWorkspace(process.cwd(), c);
    // A workspace file is checked only at its own root (WORKSPACE_COMMANDS); in a repository the
    // hooks treat it as broken, so it must not pass here.
    const errors =
      isObj(c) && "repositories" in c
        ? ["hashsmith.json here is a workspace file: run check-config at the workspace root; a repository's own file has no repositories."]
        : checkConfig(c);
    const notices = retiredNotices(c);
    const off = boardOff(c) ? { board: "off", project_folder: projectFolder(c), follow: NO_BOARD } : {};
    return verdict(errors, { ...off, ...(stdin ? { changes: configChanges(tryJson("hashsmith.json"), c) } : {}), ...(notices.length ? { notices } : {}) });
  },
  // Read-only, for /hashsmith:config: every key, this project's values and where they come from.
  "config-help": args => {
    if (args.includes("--schema")) return configSchema();
    return configHelp(tryJson("hashsmith.json"));
  },
  // The other text command: /hashsmith:config shows it as it is.
  "config-show": () => ({ text: configShow(tryJson("hashsmith.json")) }),
  tree: () => ({ ...treeState(raw("git", ["status", "--porcelain", "-z"])), branch: sh("git", ["branch", "--show-current"]) }),
  // A branch's ticket keys (review): this project's, and any other project's, never guessed.
  "branch-keys": ([name]) => {
    const branch = name ?? sh("git", ["branch", "--show-current"]);
    const key = tryJson("hashsmith.json")?.hashops?.project_key;
    const keys = branchKeys(branch);
    const ours = k => isStr(key) && key !== "" && k.startsWith(`${key}-`);
    return { branch, keys: keys.filter(ours), other_keys: keys.filter(k => !ours(k)) };
  },
  "ticket-state": keys => {
    // Remote branches count too: a teammate's handoff branch exists here only as origin/ai/… .
    const refs = prefix => sh("git", ["for-each-ref", "--format=%(refname:short)", prefix]).split("\n").filter(Boolean);
    const local = refs("refs/heads/ai");
    const branches = aiBranches(local, refs("refs/remotes/origin/ai"));
    // Work done straight on the base branch has no ai/* branch: look for the key in its commits.
    const config = tryJson("hashsmith.json");
    const base = isStr(config?.repo?.base_branch) && config.repo.base_branch.trim() ? config.repo.base_branch.trim() : null;
    // Only the commits that mention the key, however old: git's --grep narrows, commitsForKey matches
    // exactly. The key is a checked KEY-n before it reaches the command line.
    const baseLog = (ref, key) => {
      if (!/^[A-Za-z0-9]+-\d+$/.test(key)) return "";
      try {
        return raw("git", ["log", ref, "-i", "-F", `--grep=${key}`, "--format=%h%x1f%cI%x1f%s%x1f%b%x1e", "--"]);
      } catch {
        return ""; // no such ref yet (no commits, or never fetched)
      }
    };
    // Does an ai/* branch hold work of its own (withBase)? Its commits not on origin/<base>, in its
    // local and origin copies, and uncommitted changes when it is checked out. `contains`: the pushed
    // commit carrying the key (`pushed`, a checked hex sha) is already in a copy, so the branch was cut
    // after it. Unknown: null.
    const tipOf = (branch, pushed) => branchTip(args => sh("git", args), base, branch, pushed);
    // Is this merge commit in a branch, in either copy? Unknown (not fetched): no.
    const holds = (sha, branch) =>
      /^[0-9a-f]{40}$/.test(sha) &&
      [`refs/heads/${branch}`, `refs/remotes/origin/${branch}`].some(ref => {
        try {
          sh("git", ["merge-base", "--is-ancestor", sha, ref]);
          return true;
        } catch {
          return false;
        }
      });
    const logsFor = key =>
      base ? { pushed: baseLog(`refs/remotes/origin/${base}`, key), local: baseLog(`refs/heads/${base}`, key) } : { pushed: "", local: "" };
    const out = {};
    for (const key of keys) {
      const entries = [];
      for (const branch of branchesForKey(branches, key)) {
        try {
          const list = JSON.parse(
            sh("gh", ["pr", "list", "--head", branch, "--state", "all", "--json", "number,state,url,mergedAt,baseRefName,mergeCommit", "--limit", "1"]),
          );
          entries.push({ branch, pr: list[0] ?? null, local: local.includes(branch) });
        } catch {
          return { error: "gh unavailable", hint: "Install gh and run `gh auth login`, or use /hashsmith:sync KEY-12 reviewed." };
        }
      }
      const logs = logsFor(key);
      const baseState = baseStateFor(base, commitsForKey(logs.pushed, key), commitsForKey(logs.local, key));
      const branchState = entries.length === 0 ? null : ticketStateFor(withoutSuperseded(entries, holds), base);
      const tip = branchState?.state === "review" && baseState.state === "base-pushed" ? tipOf(branchState.branch, baseState.base.pushed) : null;
      out[key] = branchState ? afterMerge(withBase(branchState, baseState, tip), baseState) : baseState;
    }
    return out;
  },
  // A ticket's saved base- or other-branch patch, so sync never globs or guesses (design §4).
  "handoff-patch": keys => {
    const config = tryJson("hashsmith.json");
    const projectKey = config?.hashops?.project_key;
    const base = isStr(config?.repo?.base_branch) && config.repo.base_branch.trim() ? config.repo.base_branch.trim() : null;
    if (!isStr(projectKey) || !/^[A-Za-z0-9]+$/.test(projectKey)) return { error: "no hashops.project_key in hashsmith.json" };
    // At a workspace root, each repository keeps its patches in its own folder (work, workspace mode).
    const dir = join(homedir(), ".hashsmith", "projects", projectKey, "handoffs", ...(routedRepo ? [routedRepo] : []));
    let names = [];
    try {
      names = readdirSync(dir).map(name => ({ name, mtimeMs: statSync(join(dir, name)).mtimeMs }));
    } catch {
      // no handoffs yet
    }
    let branch = null;
    try {
      branch = sh("git", ["branch", "--show-current"]);
    } catch {
      // not a git repository: no branch is checked out
    }
    const out = {};
    for (const key of keys) {
      const hit = handoffPatch(names, key, branch, base);
      out[key] = hit ? { path: join(dir, hit.file), branch: hit.branch, current: hit.current, on_base: hit.on_base } : null;
    }
    return out;
  },
  // The one text command: its output is instructions for the model, not data.
  steps: args => stepsFor(args, [{ name: null, ...stepSettings(tryJson("hashsmith.json")) }], false),
  // The title is ticket text: stdin only, and only its letters and digits come out.
  "branch-name": args => {
    // No ticket, or another tracker's key (Jira's look the same): nothing to check it against.
    const free = args.includes("--no-ticket") || boardOff(tryJson("hashsmith.json"));
    const keys = args.filter(a => a !== "--no-ticket");
    const mine = free ? { keys: [...new Set(keys)] } : ownKeys(keys);
    if (mine.error) return mine;
    const refs = prefix => sh("git", ["for-each-ref", "--format=%(refname:short)", prefix]).split("\n").filter(Boolean);
    return branchName(mine.keys, stdinText(), aiBranches(refs("refs/heads/ai"), refs("refs/remotes/origin/ai")));
  },
  "save-patch": args => savePatch(args),
  "risk-paths": () => riskPaths(stdinText()),
  "handoff-note": keys => {
    const mine = ownKeys(keys);
    if (mine.error) return mine;
    const { branch, base, policy } = checkout();
    return handoffNote(mine.keys, stdinJson(), {
      branch,
      base,
      policy,
      sha: sh("git", ["rev-parse", "--short", sh("git", ["merge-base", "HEAD", `refs/remotes/origin/${base}`])]),
      ai: branchKeys(branch).some(k => mine.keys.includes(k)),
    });
  },
  // Workflow and package.json text is anyone's with push access: only tool and file names come out.
  changelog: () => {
    const top = repoTop();
    const workflows = join(top, ".github", "workflows");
    const detected = changelogDetect({
      names: tryList(top),
      packageJson: tryJson(join(top, "package.json")),
      workflows: tryList(workflows).filter(f => /\.ya?ml$/i.test(f)).map(f => tryRead(join(workflows, f)) ?? ""),
    });
    const stored = tryJson(join(top, "hashsmith.json"))?.changelog;
    return changelogDecision(isObj(stored) ? stored : null, detected);
  },
  "changelog-check": ([type]) => {
    const config = tryJson(join(repoTop(), "hashsmith.json"));
    const log = config?.changelog;
    if (!isObj(log) || !CHANGELOG_MODES.includes(log.mode)) return { error: "hashsmith.json has no changelog key: run the CLI's changelog first" };
    if (!COMMIT_TYPES.includes(type)) return { error: `commit type must be one of ${COMMIT_TYPES.join(", ")}` };
    if (log.mode !== "write") return { mode: log.mode, path: log.path, needs_entry: false };
    const patch = process.stdin.isTTY ? "" : readFileSync(0, "utf8");
    const fileText = tryRead(join(repoTop(), log.path));
    return { mode: log.mode, path: log.path, ...changelogCheck(type, patch, log.path, { key: config?.hashops?.project_key ?? null, fileText }) };
  },
  // The plugin's own files, wherever the CLI runs from: feedback is filed from any repo.
  "feedback-target": () =>
    feedbackTarget(
      tryJson(fileURLToPath(new URL("../hooks/feedback-board.json", import.meta.url))),
      tryJson(fileURLToPath(new URL("../.claude-plugin/plugin.json", import.meta.url))),
    ),
};

const NO_BOARD = fileURLToPath(new URL("../reference/no-board.md", import.meta.url));

/** The folder name under ~/.hashsmith/projects: the project key, or with the board off and no key,
 *  the repository's folder name and a short hash of its path. Null: neither. */
function projectFolder(c) {
  const key = c?.hashops?.project_key;
  if (isStr(key) && /^[A-Z0-9]+$/.test(key)) return key;
  if (!boardOff(c)) return null;
  const top = repoTop();
  return `${basename(top).replace(/[^A-Za-z0-9_-]+/g, "-")}-${createHash("sha256").update(top).digest("hex").slice(0, 8)}`;
}

/** This project's ticket keys from the command line. */
function ownKeys(keys) {
  const key = tryJson("hashsmith.json")?.hashops?.project_key;
  if (!isStr(key) || !/^[A-Z0-9]+$/.test(key)) return { error: "no hashops.project_key in hashsmith.json" };
  if (!keys.length || !keys.every(k => /^[A-Z0-9]+-\d+$/.test(k) && k.startsWith(`${key}-`))) return { error: `pass ticket keys of this project, like ${key}-12` };
  return { keys: [...new Set(keys)], project: key };
}

/** The checked-out branch, and the base branch and policy from hashsmith.json. */
function checkout() {
  const repo = tryJson("hashsmith.json")?.repo;
  const base = isStr(repo?.base_branch) ? repo.base_branch.trim() : "";
  if (!base) throw new Error("no repo.base_branch in hashsmith.json");
  const branch = sh("git", ["branch", "--show-current"]);
  if (!branch) throw new Error("no branch is checked out (a detached HEAD)");
  return { branch, base, policy: repo.branch_policy || "managed" };
}

/** Saves the change as a patch outside the repository (design §8), never touching the index. The
 *  ticket's own ai/* branch, and the base branch, are compared with where they left origin/<base>,
 *  so committed work counts; any other branch may carry other work, so only what is uncommitted.
 *  Named after the branch; on a branch that is not the ticket's own, after each ticket too, so two
 *  tickets never share a file and handoff-patch finds it. */
function savePatch(args) {
  const cut = args.indexOf("--");
  const flags = cut === -1 ? args : args.slice(0, cut);
  const paths = cut === -1 ? [] : args.slice(cut + 1);
  const quick = flags.includes("--quick");
  const keys = [];
  const exclude = [];
  for (let i = 0; i < flags.length; i++) {
    if (flags[i] === "--quick") continue;
    if (flags[i] !== "--exclude") keys.push(flags[i]);
    else if (flags[i + 1] === undefined) return { error: "--exclude needs a path" };
    else exclude.push(flags[++i]);
  }
  if (quick ? keys.length || exclude.length || !paths.length : paths.length) return { error: "usage: save-patch KEY... [--exclude PATH]..., or save-patch --quick -- PATH..." };
  const project = projectFolder(tryJson("hashsmith.json"));
  const mine = quick ? { keys: [], project } : ownKeys(keys);
  if (mine.error) return mine;
  if (!mine.project) return { error: "no hashops.project_key in hashsmith.json" };
  const git = a => {
    const r = spawnSync("git", a, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
    if (r.error) throw r.error;
    return r;
  };
  let from = "HEAD";
  let names = ["quick"];
  if (!quick) {
    const { branch, base } = checkout();
    const own = branchKeys(branch).some(k => mine.keys.includes(k));
    if (own || branch === base) from = sh("git", ["merge-base", "HEAD", `refs/remotes/origin/${base}`]);
    const dashed = branch.replaceAll("/", "-");
    names = own ? [dashed] : mine.keys.map(k => `${dashed}-${k}`);
  }
  const { patch, files, skipped, unmatched } = buildPatch(git, { from, only: quick ? paths : null, exclude });
  if (unmatched) return { error: `no changed file at ${unmatched.join(", ")}: paths are relative to the repository's top folder` };
  if (!files.length) return { error: "nothing to save: no changed files here", skipped };
  const dir = join(homedir(), ".hashsmith", "projects", mine.project, quick ? "quick" : "handoffs", ...(routedRepo ? [routedRepo] : []));
  mkdirSync(dir, { recursive: true });
  const saved = names.map(n => join(dir, `${n}.patch`));
  for (const path of saved) writeFileSync(path, patch);
  return { path: saved[0], ...(saved.length > 1 ? { copies: saved.slice(1) } : {}), files, skipped, ...(quick ? { risk: riskPaths(patch) } : {}) };
}

/** The strictest rule for committing in these folders' settings and the developer's own, and the files it is in. */
function commitRule(dirs) {
  const files = [...dirs.flatMap(d => ["settings.json", "settings.local.json"].map(f => join(d, ".claude", f))), join(homedir(), ".claude", "settings.json")];
  const found = files.map(file => ({ file, rule: gitCommitRule(tryJson(file)) }));
  const rule = ["deny", "ask", "allow"].find(r => found.some(f => f.rule === r)) ?? "none";
  return { rule, ...(rule === "deny" ? { denied_in: found.filter(f => f.rule === "deny").map(f => f.file) } : {}) };
}

/** The command that commits exactly these files, for the developer to approve at the prompt. It writes
 *  only the message file, outside the repository, so no ticket text is ever on a command line. */
function commitCommand(args) {
  if (args[0] !== "--" || args.length < 2) return { error: "usage: commit-command -- PATH... (the commit message on stdin)" };
  const paths = [...new Set(args.slice(1))];
  const config = tryJson("hashsmith.json");
  if (![undefined, "", "ask"].includes(config?.repo?.commits)) return { error: "this project keeps commits to the developer (repo.commits)" };
  const { denied_in: denied } = commitRule(routedRepo ? [".", routedRoot] : ["."]);
  if (denied) return { error: `git add or git commit is denied in ${denied.join(", ")}`, denied_in: denied };
  const message = process.stdin.isTTY ? "" : readFileSync(0, "utf8").trim();
  if (!message) return { error: "stdin must be the commit message" };
  const project = projectFolder(config);
  if (!project) return { error: "no hashops.project_key in hashsmith.json" };
  const branch = sh("git", ["branch", "--show-current"]);
  if (!branch) return { error: "no branch is checked out (a detached HEAD)" };
  const env = paths.find(isEnvFile);
  if (env) return { error: `${env} is an env file: Hashsmith never commits one` };
  const odd = paths.find(p => /[*?]/.test(p) || p.startsWith(":"));
  if (odd) return { error: `${named(odd)} is not one file's name` };
  const fresh = new Set(gitPaths(["ls-files", "-z", "--others", "--exclude-standard"]));
  // A renamed file is two entries: its new path, then its old one on its own.
  const status = raw("git", ["status", "--porcelain", "-z", "--untracked-files=all"]).split("\0");
  const changed = new Set([...fresh, ...status.map(e => (/^[ MADRCTU]{2} /.test(e) ? e.slice(3) : e))]);
  const unknown = paths.filter(p => !changed.has(p));
  if (unknown.length) return { error: `no changed file at ${unknown.map(named).join(", ")}: paths are relative to the repository's top folder` };
  const dir = join(homedir(), ".hashsmith", "projects", project, "commits", ...(routedRepo ? [routedRepo] : []));
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "message.txt");
  writeFileSync(file, `${message}\n`);
  const quoted = s => `'${s.replaceAll("'", "'\\''")}'`;
  const git = routedRepo ? `git -C ${quoted(process.cwd())}` : "git";
  const add = paths.filter(p => fresh.has(p));
  return {
    command: [...(add.length ? [`${git} add -N -- ${add.map(quoted).join(" ")}`] : []), `${git} commit -F ${quoted(file)} -- ${paths.map(quoted).join(" ")}`].join(" && "),
    branch,
    on_base: branch === config?.repo?.base_branch,
    files: paths.length,
    new_files: add,
    secrets: paths.flatMap(path => secretsIn(plainText(path) ?? "").map(hit => ({ path, ...hit }))),
  };
}

/** What a repository's hashsmith.json says to `steps`. A value check-config would reject counts as
 *  unset. */
function stepSettings(c) {
  const pick = (v, values) => (values.includes(v) ? v : "");
  const mode = pick(c?.changelog?.mode, CHANGELOG_MODES);
  return { board_off: boardOff(c), base_branch: isStr(c?.repo?.base_branch) ? c.repo.base_branch.trim() : "", branch_policy: pick(c?.repo?.branch_policy, BRANCH_POLICIES), commits: c?.repo?.commits, changelog_mode: mode, changelog_path: mode ? c.changelog.path : null };
}

function stepsFor(argv, repositories, workspace) {
  // One change without a ticket, or a project whose board is off: the same steps.
  const ticket = !argv.includes("--no-ticket") && !repositories.some(r => r.board_off);
  const args = argv.filter(a => a !== "--no-ticket");
  const at = args.indexOf("--speed");
  const speed = at === -1 ? "normal" : args[at + 1];
  const [skill, ...rest] = at === -1 ? args : args.filter((_, i) => i !== at && i !== at + 1);
  if (!Object.hasOwn(PLANS, skill ?? "") || rest.length || !SPEEDS.includes(speed))
    return { error: `usage: steps <${Object.keys(PLANS).join("|")}> [--speed ${SPEEDS.join("|")}] [--no-ticket]` };
  return { text: stepsText(skill, speed, repositories, { workspace, ticket }) };
}

/** Where a command runs. At a workspace root: in the repository `--repo` names, or at the root for a
 *  workspace command, or not at all. `--repo` anywhere else fails. Returns `{result}` when the
 *  command already ran (or cannot), else `{args}` to run COMMANDS[cmd] at the repo's top level. */
function route(cmd, argv) {
  const flag = parseRepoFlag(argv);
  if (flag.error) return { result: { error: flag.error } };
  const root = process.cwd();
  const workspace = workspaceAt(root);
  if (flag.repo !== null) {
    let target;
    if (workspace) target = resolveRepository(root, workspace, flag.repo);
    // Onboarding a workspace runs the per-repository commands before the root file exists: in a
    // plain folder (no hashsmith.json, not inside a repository), a direct child repository.
    else if (tryRead(join(root, "hashsmith.json")) === null && !gitTop(root)) target = bootstrapRepository(root, flag.repo);
    else return { result: { error: "--repo works only at a workspace root (a hashsmith.json with repositories)." } };
    if (target.error) return { result: target };
    process.chdir(target.dir); // checked: a repository's own top folder inside the root
    routedRepo = flag.repo;
    routedRoot = root;
  } else if (workspace) {
    if (WORKSPACE_COMMANDS[cmd]) return { result: WORKSPACE_COMMANDS[cmd](flag.args, root, workspace) };
    // git-switch reads the root's own .claude settings: the ones a session here runs under; config-help,
    // the root file's keys.
    if (["lists-before-todo", "feedback-target", "git-switch", "git-commit", "config-help", "config-show"].includes(cmd)) return { result: COMMANDS[cmd](flag.args) };
    return { result: { error: "This is a workspace root: pass --repo <name>.", repositories: Object.keys(workspace.repositories ?? {}) } };
  }
  return { args: flag.args };
}

if (isMain(import.meta.url)) {
  const [cmd, ...argv] = process.argv.slice(2);
  if (!COMMANDS[cmd]) {
    process.stderr.write(`usage: hashsmith.mjs <${Object.keys(COMMANDS).join("|")}> [args] [--repo <name> at a workspace root]\n`);
    process.exit(2);
  }
  let result;
  try {
    let args;
    ({ result, args } = route(cmd, argv));
    if (result === undefined) {
      // Every command reads the repo's root files (hashsmith.json, .env.example, …), even from a subfolder.
      const top = repoTop();
      if (top !== process.cwd()) process.chdir(top);
      result = COMMANDS[cmd](args);
    }
  } catch (e) {
    // One JSON line, always: a failure the command did not expect (say, git outside a repository).
    result = { error: `${cmd} failed: ${String(e?.message ?? e).split("\n")[0]}` };
  }
  process.stdout.write(`${(cmd === "steps" || cmd === "config-show") && !result.error ? result.text : JSON.stringify(result)}\n`);
  if (result?.error) process.exit(2);
  if ((cmd === "check-config" || cmd === "feedback-target") && !result.ok) process.exit(1);
}
