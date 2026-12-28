#!/usr/bin/env node
// Every hashsmith.json key, in one table (HSM-30). check-config takes its key names and allowed
// values from here and rejects any other name (HSM-38), config-help prints it, and
// hashsmith.schema.json is generated from it (`npm run schema`); tests fail when any of them
// drifts. A new key gets a row here and its description in reference/config.md, in the same
// change. Run directly, it prints the schema.
import { isMain, REPO_NAME } from "../hooks/lib.mjs";

const UUID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
const BOTH = ["repository", "workspace"];
const REPO = ["repository"];
const LISTS = [
  ["todo", "To Do"],
  ["in_progress", "In Progress"],
  ["review", "Review"],
  ["qa", "QA"],
  ["done", "Done"],
];

/** One row per key, in the order config-help shows them.
 *  - values: the allowed values (an array) or what a value looks like (a phrase).
 *  - empty: "" is accepted and means unset.
 *  - default: what applies when unset; null when it is looked up or asked instead (`unset` says which).
 *  - essential: every skill needs it (version and hashops); with `required`, missing means onboard
 *    again. Not reference/config.md's "core", which covers every key above `learned`.
 *  - required: must be present whenever its section is.
 *  - files: the hashsmith.json files that may hold it (a repository's, a workspace root's).
 *  - choices: for an allowed-values list a developer picks from, each value in plain words.
 *  - names: for a `<name>` segment, the pattern each name follows.
 *  - schema: its JSON Schema, when `values` is a phrase.
 *  - onboard: how /hashsmith:onboard gets it (HSM-39), one of ONBOARD_WAYS: `lookup` (HashOps,
 *    checked without a question and looked up only when missing or stale), `detect` (found in the
 *    repository as reference/config.md's lookup table says; the found value is the recommendation),
 *    `ask` (asked, the default recommended) or `keep` (never asked: written by Hashsmith itself). */
export const ONBOARD_WAYS = ["lookup", "detect", "ask", "keep"];
export const CONFIG_KEYS = [
  { key: "version", onboard: "keep", values: [1], default: null, unset: "written at onboarding", essential: true, required: true, files: BOTH, about: "Config shape version; Hashsmith migrates older shapes on read." },
  { key: "board.mode", onboard: "ask", values: ["hashops", "off"], default: "hashops", files: REPO, about: "Where this project's tickets live: on its HashOps board, or somewhere Hashsmith does not touch (Jira, Trello, nowhere).", choices: { hashops: "HashOps board, kept up to date for you", off: "no board: you track tickets elsewhere, or not at all" } },
  { key: "hashops.project_id", onboard: "lookup", values: "a UUID", default: null, unset: "looked up: the HashOps project linked to this repository, else your pick", essential: true, required: true, files: BOTH, about: "The HashOps project this repository's tickets live in.", schema: { type: "string", pattern: `^${UUID}$` } },
  { key: "hashops.project_key", onboard: "lookup", values: "upper-case letters and digits", default: null, unset: "looked up with the project", essential: true, required: true, files: BOTH, about: "The task-code prefix (ACME-12); the scope hook checks every task code against it.", schema: { type: "string", pattern: "^[A-Z0-9]+$" } },
  { key: "hashops.board_id", onboard: "lookup", values: "a UUID", default: null, unset: "looked up: the project's one active board, else asked", essential: true, required: true, files: BOTH, about: "The board Hashsmith reads and moves tickets on.", schema: { type: "string", pattern: `^${UUID}$` } },
  ...LISTS.map(([k, name]) => ({
    key: `hashops.lists.${k}`,
    onboard: "lookup",
    values: 'a UUID, or ""',
    empty: true,
    default: null,
    unset: `looked up on the board by name (${name})`,
    essential: true,
    required: true,
    files: BOTH,
    about: `The board's ${name} list.`,
    schema: { type: "string", pattern: `^$|^${UUID}$` },
  })),
  { key: "hashops.ai_tag", onboard: "lookup", values: "a tag name", default: null, unset: "written at onboarding: hashsmith", essential: true, required: true, files: BOTH, about: "The tag on every ticket Hashsmith works; sync and qa follow only tagged tickets.", schema: { type: "string", pattern: "\\S" } },
  { key: "repo.base_branch", onboard: "detect", values: "a branch name", default: null, unset: "looked up: the PR target in the project's CLAUDE.md, else origin/HEAD", required: true, files: REPO, about: "What ai/* branches are cut from and PRs target.", schema: { type: "string", pattern: "\\S" } },
  { key: "repo.branch_policy", onboard: "ask", values: ["managed", "current", "confirm"], empty: true, default: "managed", files: REPO, about: "How work and qa pick a branch: a new ai/* branch, the checked-out one, or ask before each switch.", choices: { managed: "a new ai/ branch for each ticket", current: "stay on the branch you have checked out", confirm: "ask you before each switch" } },
  { key: "repo.commits", onboard: "ask", values: ["ask", "never"], empty: true, default: "ask", files: REPO, about: "Whether Hashsmith may commit a finished change after the developer's yes; it never pushes.", choices: { ask: "Hashsmith commits when you say yes", never: "you commit yourself" } },
  { key: "qa.base_url", onboard: "detect", values: "http://localhost:<port> or http://127.0.0.1:<port>", empty: true, default: null, unset: "looked up from the dev script, else asked", required: true, files: REPO, about: "The local app QA and design screenshots open; never a hosted one.", schema: { type: "string", pattern: "^$|^https?://(localhost|127\\.0\\.0\\.1)(:\\d+)?(/\\S*)?$" } },
  { key: "qa.mode", onboard: "detect", values: ["browser", "code"], empty: true, default: null, unset: "asked when qa starts", files: REPO, about: "How qa verifies: in the browser, or by code and tests for a project with no web UI.", choices: { browser: "in the browser, on your local app", code: "from code and tests, no browser" } },
  { key: "sonar.project_key", onboard: "detect", values: "a SonarQube project key", empty: true, default: null, unset: "looked up from sonar-project.properties, else hashlogics_<repo>", required: true, files: REPO, about: "The Sonar project self-review reads issues from, when Sonar tools are present.", schema: { type: "string" } },
  { key: "sentry.project", onboard: "detect", values: "a Sentry project", empty: true, default: null, unset: "looked up from the Sentry tools, when the session has them", required: true, files: REPO, about: "The Sentry project for issue details.", schema: { type: "string" } },
  { key: "changelog.mode", onboard: "detect", values: ["write", "commits", "off"], default: null, unset: "detected by the CLI's changelog, else asked once", required: true, files: REPO, about: "How the changelog is kept: Hashsmith writes entries, a tool builds it from commits, or off.", choices: { write: "Hashsmith writes the entries", commits: "a tool builds it from commit messages", off: "none" } },
  { key: "changelog.path", onboard: "detect", values: "a .md file at the repository root", default: null, unset: "detected with the mode", required: true, files: REPO, about: "The changelog file Hashsmith writes entries to in write mode.", schema: { type: "string", pattern: "^[^/\\\\]+\\.[mM][dD]$" } },
  {
    key: "intake.processed_meetings",
    onboard: "keep",
    values: '[{id, on: YYYY-MM-DD, tickets: ["KEY-12"], note?}]',
    default: [],
    files: BOTH,
    about: "Meetings intake already turned into tickets, so none is processed twice.",
    schema: {
      type: "array",
      items: {
        type: "object",
        required: ["id", "on", "tickets"],
        additionalProperties: false,
        properties: {
          id: { type: "string" },
          on: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
          tickets: { type: "array", items: { type: "string", pattern: "^[A-Z0-9]+-\\d+$" } },
          note: { type: "string" },
        },
      },
    },
  },
  { key: "repositories.<name>.path", onboard: "keep", values: "a relative folder inside the workspace", names: REPO_NAME, default: null, unset: "written when the workspace is onboarded", required: true, files: ["workspace"], about: "Each repository of the workspace and its folder; its settings live in its own hashsmith.json.", schema: { type: "string", minLength: 1 } },
  {
    key: "learned.<name>",
    onboard: "keep",
    values: "{value, why, source, added: YYYY-MM-DD}",
    names: /^[a-z][a-z0-9_]*$/,
    default: null,
    unset: "added by Hashsmith under reference/config.md's rules",
    files: BOTH,
    about: "Project facts Hashsmith saved so it need not ask again, each with why and how to look it up again.",
    schema: {
      type: "object",
      required: ["value", "why", "source", "added"],
      additionalProperties: false,
      properties: { value: {}, why: { type: "string" }, source: { type: "string" }, added: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } },
    },
  },
];

/** What a developer can change, as /hashsmith:config shows it: a line per topic, in this order. The
 *  other keys are ids and records Hashsmith keeps itself. */
export const TOPICS = [
  { id: "tickets", title: "Tickets", keys: ["board.mode"] },
  { id: "branches", title: "Branches", keys: ["repo.branch_policy", "repo.base_branch"] },
  { id: "commits", title: "Commits", keys: ["repo.commits"] },
  { id: "qa", title: "Testing (QA)", keys: ["qa.mode", "qa.base_url"] },
  { id: "changelog", title: "Changelog", keys: ["changelog.mode", "changelog.path"] },
  { id: "sonar", title: "Sonar", keys: ["sonar.project_key"] },
  { id: "sentry", title: "Sentry", keys: ["sentry.project"] },
];

/** Keys older files may still hold: read, ignored and named in check-config's `notices`, never an
 *  error, so an update breaks nobody's file. */
export const RETIRED_KEYS = {
  preferences: "work's speeds (Quick, Normal, Careful) replaced the question level in 0.14.0. It can be deleted.",
};

/** Each object's allowed key names, from the rows (HSM-38): "" is the file itself, `<name>` a map
 *  of any valid name, and `[]` an array's items (an object row's own fields come from its schema).
 *  check-config rejects every other key, and the schema closes the same objects. */
export const KNOWN_KEYS = (() => {
  const known = {};
  const add = (path, child) => {
    const list = (known[path] ??= []);
    if (!list.includes(child)) list.push(child);
  };
  for (const r of CONFIG_KEYS) {
    const parts = r.key.split(".");
    parts.forEach((part, i) => add(parts.slice(0, i).join("."), part));
    for (const k of Object.keys(r.schema?.properties ?? {})) add(r.key, k);
    for (const k of Object.keys(r.schema?.items?.properties ?? {})) add(`${r.key}[]`, k);
  }
  return known;
})();

const leafSchema = r => ({
  description: r.about,
  ...(r.schema ?? { enum: r.empty ? [...r.values, ""] : r.values }),
  ...(r.default !== null ? { default: r.default } : {}),
});

/** hashsmith.json's JSON Schema, from the table: one schema for a repository's file and a
 *  workspace root's (check-config tells them apart). */
export function configSchema() {
  const root = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "hashsmith.json",
    description: "Hashsmith's per-project config. Generated from scripts/config-keys.mjs (npm run schema); the CLI's check-config is the full check.",
    type: "object",
    properties: {},
  };
  const node = { "": root };
  const sections = new Set([""]);
  for (const r of CONFIG_KEYS) {
    const parts = r.key.split(".");
    parts.forEach((part, i) => {
      const parentPath = parts.slice(0, i).join(".");
      const path = parts.slice(0, i + 1).join(".");
      const parent = node[parentPath];
      const last = i === parts.length - 1;
      const child = node[path] ?? (last ? leafSchema(r) : { type: "object", properties: {} });
      node[path] = child;
      if (!last) sections.add(path);
      if (part === "<name>") {
        parent.propertyNames = { pattern: r.names.source };
        parent.additionalProperties = child;
      } else {
        parent.properties ??= {};
        parent.properties[part] = child;
      }
      // Required within its section; at the top only the essential sections are.
      // hashops is left out there: a project with board.mode off has none (check-config knows).
      const needed = r.required && part !== "<name>" && (i > 0 || (r.essential && part !== "hashops"));
      if (needed && !(parent.required ??= []).includes(part)) parent.required.push(part);
    });
  }
  for (const [k, why] of Object.entries(RETIRED_KEYS)) root.properties[k] = { description: `No longer used: ${why}`, deprecated: true };
  // Every section is closed, as check-config is; a map of names stays open to any valid name.
  for (const path of sections) if (!node[path].propertyNames) node[path].additionalProperties = false;
  return root;
}

if (isMain(import.meta.url)) process.stdout.write(`${JSON.stringify(configSchema(), null, 2)}\n`);
