// The mechanical parts of work's flow, so the model never assembles them by hand: the branch name,
// the saved patch, the risk check on it and the handoff note. Pure functions, except buildPatch,
// which reads git through the runner it is given. hashsmith.mjs turns them into commands.
import { isEnvFile } from "../hooks/env-guard.mjs";

const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const TICKET_KEY = /^[A-Z0-9]+-\d+$/;

// ---- Branch name ---------------------------------------------------------------------------------

const FILLER = new Set(["a", "an", "the", "to", "for", "of", "in", "on", "and", "or", "with", "from", "by", "is", "are", "be", "it", "its", "that", "this", "when", "should", "let", "lets", "so"]);

/** ai/<KEY>[-<KEY>]-<slug>, or ai/<slug> for a change with no ticket: two to four words of the title, plain letters and digits only, so ticket
 *  text can never put anything else in a command. A name already taken (a merged branch a QA bounce
 *  comes back to) gets -2, -3, …. */
export function branchName(keys, title, taken = []) {
  if (!keys.every(k => TICKET_KEY.test(k))) return { error: "ticket keys look like ACME-12" };
  const words = String(title ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const strong = words.filter(w => !FILLER.has(w));
  const slug = (strong.length >= 2 ? strong : words).slice(0, 4).join("-").slice(0, 50).replace(/-+$/, "") || "change";
  const name = `ai/${[...keys, slug].join("-")}`;
  let n = 1;
  while (taken.includes(n === 1 ? name : `${name}-${n}`)) n++;
  return { branch: n === 1 ? name : `${name}-${n}` };
}

// ---- Patch ---------------------------------------------------------------------------------------

const DIFF = ["-c", "core.quotePath=off", "diff", "--no-renames", "--no-ext-diff", "--no-color", "--src-prefix=a/", "--dst-prefix=b/"];

/** The change as one patch, new files included, without touching the index. `git(args)` returns
 *  {status, stdout}. `from`: the commit to compare with. `only`: just these paths (Quick).
 *  `exclude`: files that are not this change's (a folder covers what is inside it). Env files are
 *  left out and named: Hashsmith never reads them. No rename detection: it would show the old half of
 *  a renamed env file under its new name. `unmatched`: given paths that name no changed file. */
export function buildPatch(git, { from, only = null, exclude = [] }) {
  const read = args => {
    const r = git(args);
    if (r.status !== 0) throw new Error(`git ${args.find(a => /^[a-z]/.test(a) && !a.includes("="))} failed`);
    return r.stdout;
  };
  const list = out => out.split("\0").filter(Boolean);
  const clean = p => p.replace(/^(\.\/)+/, "").replace(/\/+$/, "");
  const spec = (only ?? ["."]).map(p => (p === "." ? "." : `:(literal)${p}`));
  const left = exclude.map(p => `:(exclude,literal)${clean(p)}`);
  const covers = (p, f) => p === "." || f === clean(p) || f.startsWith(`${clean(p)}/`);
  const changed = list(read(["diff", "--no-renames", "--name-only", "-z", from, "--", ...spec]));
  const fresh = list(read(["ls-files", "--others", "--exclude-standard", "-z", "--", ...spec]));
  const unmatched = [...(only ?? []), ...exclude].filter(p => ![...changed, ...fresh].some(f => covers(p, f)));
  if (unmatched.length) return { patch: "", files: [], skipped: [], unmatched };
  const kept = f => !exclude.some(p => covers(p, f));
  const tracked = changed.filter(kept);
  const untracked = fresh.filter(kept);
  const skipped = [...tracked, ...untracked].filter(f => isEnvFile(f) || f.endsWith("/"));
  const env = tracked.filter(isEnvFile).map(p => `:(exclude,literal)${p}`);
  let patch = tracked.length > env.length ? read([...DIFF, from, "--", ...spec, ...left, ...env]) : "";
  const added = untracked.filter(f => !skipped.includes(f));
  for (const f of added) {
    const r = git([...DIFF, "--no-index", "--", "/dev/null", f]);
    if (r.status !== 1 && r.status !== 0) throw new Error("git diff of a new file failed");
    patch += r.stdout;
  }
  // A file removed from the index but still on disk is in both lists.
  return { patch, files: [...new Set([...tracked.filter(f => !isEnvFile(f)), ...added])], skipped };
}

// ---- Risk ----------------------------------------------------------------------------------------

/** What makes a Quick change need Careful (design §6 work): a path in one of these areas. `words`
 *  match whole words of the path (camelCase, dashes and folders split it), singular or plural. */
export const RISK_AREAS = [
  { area: "login", words: ["auth", "authentication", "login", "logout", "signin", "signup", "password", "oauth", "sso", "saml", "jwt", "mfa", "otp", "session"] },
  { area: "permissions", words: ["permission", "role", "rbac", "acl", "rls", "policy", "authorization"] },
  { area: "payments", words: ["payment", "billing", "checkout", "invoice", "stripe", "paypal", "refund", "payroll", "salary"] },
  { area: "secrets", words: ["secret", "credential", "vault", "encryption"], path: /\.(pem|key|p12)$|(^|\/)\.env/i },
  { area: "database migration", words: ["migration"], path: /\.sql$|(^|\/)(db\/migrate|alembic)\/|\.prisma$/i },
];
export const QUICK_LIMIT = { files: 8, lines: 200 };
// Tests and prose cannot change who gets in or what is charged; generated files say nothing of size.
const HARMLESS = /(^|\/)(__tests__|tests?|spec|docs?)\/|\.(test|spec)\.[a-z]+$|\.(md|mdx|txt)$/i;
const GENERATED = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|poetry\.lock|Cargo\.lock|composer\.lock|Gemfile\.lock)$/;

const pathWords = path =>
  path
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .flatMap(w => [w, w.replace(/ies$/, "y"), w.replace(/s$/, "")]);

/** The files a patch touches and how many lines it adds and removes in each. */
export function patchFiles(patch) {
  const files = [];
  let file = null;
  let inHunk = false;
  const clean = p => p.replace(/\t.*$/, "").replace(/^"(.*)"$/, "$1").replace(/^[ab]\//, "");
  for (const line of String(patch ?? "").split("\n")) {
    if (line.startsWith("diff --git ")) {
      const m = /^diff --git "?a\/(.*?)"? "?b\/(.*?)"?$/.exec(line);
      files.push((file = { path: m ? m[2] : line.slice(11), old: m ? m[1] : null, lines: 0 }));
      inHunk = false;
    } else if (!file) continue;
    else if (line.startsWith("@@")) inHunk = true;
    else if (!inHunk && line.startsWith("+++ ") && line !== "+++ /dev/null") file.path = clean(line.slice(4));
    else if (!inHunk && line.startsWith("--- ") && line !== "--- /dev/null") file.old = clean(line.slice(4));
    else if (inHunk && /^[+-]/.test(line)) file.lines++;
  }
  return files;
}

/** Is this patch still a Quick change? The floor under the model's own judgment: it reads paths and
 *  size only, so "not risky" never proves a change safe. */
export function riskPaths(patch) {
  const files = patchFiles(patch);
  const risky = [];
  for (const f of files)
    for (const path of new Set([f.path, f.old].filter(Boolean))) {
      const env = RISK_AREAS.find(a => a.path?.test(path) && !HARMLESS.test(path));
      const words = HARMLESS.test(path) ? [] : pathWords(path);
      const hit = RISK_AREAS.find(a => a.words.some(w => words.includes(w))) ?? env;
      if (hit) {
        risky.push({ path, area: hit.area });
        break;
      }
    }
  const counted = files.filter(f => !GENERATED.test(f.path));
  const lines = counted.reduce((n, f) => n + f.lines, 0);
  const large = counted.length > QUICK_LIMIT.files || lines > QUICK_LIMIT.lines;
  return { careful: risky.length > 0 || large, risky, files: counted.length, lines, large };
}

// ---- Handoff note --------------------------------------------------------------------------------

const RESULTS = ["pass", "fail", "blocked", "pre-existing"];
const COMMIT_TYPES = ["feat", "fix", "perf", "docs", "refactor", "test", "build", "ci", "style", "chore"];
const text = v => typeof v === "string" && v.trim() !== "";

/** What is wrong with the facts given for a handoff note; [] means it can be written. */
function noteProblems(f) {
  if (!isObj(f)) return ["stdin must be a JSON object (reference/handoff-template.md lists the facts)"];
  const e = [];
  const rows = (k, ok, shape, needed = true) => {
    if (f[k] === undefined && !needed) return;
    if (!Array.isArray(f[k]) || (needed && !f[k].length) || !f[k].every(ok)) e.push(`${k} must be a list of ${shape}`);
  };
  rows("changed", r => text(r?.path) && text(r?.what), "{path, what}");
  rows("verify", text, "steps");
  rows("checks", r => text(r?.check) && RESULTS.includes(r?.result) && text(r?.evidence), `{check, result: ${RESULTS.join(" | ")}, evidence}`);
  rows("screenshots", text, "paths", false);
  rows("left", text, "lines", false);
  if (!text(f.pr?.title) || !text(f.pr?.body)) e.push("pr must be {title, body}");
  if (!COMMIT_TYPES.includes(f.commit?.type) || !text(f.commit?.summary) || !text(f.commit?.body)) e.push(`commit must be {type: ${COMMIT_TYPES.join(" | ")}, summary, body}`);
  else if (f.commit.scope !== undefined && !/^[a-z][a-z0-9-]*$/.test(f.commit.scope)) e.push("commit.scope must be lower-case letters, digits and -");
  if (f.changelog !== undefined && !text(f.changelog)) e.push("changelog must be one line");
  return e;
}

/** The handoff comment (reference/handoff-template.md), its commit message and its overall result.
 *  `at`: {branch, base, sha, policy, ai}, read from git and hashsmith.json, never from the facts. */
export function handoffNote(keys, facts, at) {
  if (!keys.length || !keys.every(k => TICKET_KEY.test(k))) return { error: "pass the handoff's ticket keys, like ACME-12" };
  const problems = noteProblems(facts);
  if (problems.length) return { error: problems.join("; ") };
  const all = keys.join(", ");
  const overall = facts.checks.some(c => c.result === "fail") ? "red" : "green";
  const blocked = facts.checks.filter(c => c.result === "blocked").length;
  const verification = [
    `Verification: ${overall}${blocked ? `, ${blocked} blocked (not verified)` : ""}`,
    ...facts.checks.map(c => `- ${c.check} — ${c.result} — ${c.evidence}`),
  ];
  const summary = facts.commit.summary.trim().replace(/\s*\((?:[A-Z0-9]+-\d+(?:,\s*)?)+\)$/, "").split("\n")[0];
  const commit = `${facts.commit.type}${facts.commit.scope ? `(${facts.commit.scope})` : ""}: ${summary} (${all})\n\n${facts.commit.body.trim()}`;
  const unnamed = keys.filter(k => !new RegExp(`(?<![A-Za-z0-9])${k}(?!\\d)`).test(facts.pr.title));
  const nothing = "ran no other git write. The change is unstaged:";
  const git = at.ai
    ? `Hashsmith created the branch ${at.branch} from origin/${at.base} (no upstream set: push it with git push -u origin HEAD) and ${nothing} review, commit, push and open a PR into ${at.base}, with ${all} in its title. The ticket moves to QA when the PR is merged.`
    : at.branch === at.base
      ? `Hashsmith created no branch and ran no git write. The change is on ${at.base}, unstaged: review it, commit with the commit message above (keep ${all} in it) and push. The ticket moves to QA once that commit is on origin/${at.base}.`
      : `Hashsmith created no branch and ran no git write (branch policy: ${at.policy}). The change is on ${at.branch}, unstaged: review it, commit with the commit message above (keep ${all} in it, and in the PR title) and push. The ticket moves to QA once that commit is on origin/${at.base}.`;
  const section = (title, lines) => (lines?.length ? [`${title}\n${lines.join("\n")}`] : []);
  const note = [
    `Handoff (Hashsmith) — branch ${at.branch}, at ${at.sha}`,
    ...section("What changed", facts.changed.map(c => `- ${c.path} — ${c.what}`)),
    ...section("How to verify", facts.verify.map((s, i) => `${i + 1}. ${s}`)),
    ...section("Screenshots", facts.screenshots?.map(s => `- ${s}`)),
    verification.join("\n"),
    ...section("Left for the developer", facts.left?.map(l => `- ${l}`)),
    `Draft PR description\n${facts.pr.title}${unnamed.length ? ` (${unnamed.join(", ")})` : ""}\n${facts.pr.body.trim()}\nCloses ${all}.`,
    `Commit message\n${commit}`,
    ...(facts.changelog ? [`Changelog: ${facts.changelog.replace(/^Changelog:\s*/, "")}`] : []),
    `Git\n${git}`,
  ].join("\n\n");
  return { overall, blocked, commit_message: commit, note };
}
