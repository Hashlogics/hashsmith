// The mechanical parts of work's flow (scripts/handoff.mjs) and their CLI commands.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { branchName, handoffNote, patchFiles, QUICK_LIMIT, riskPaths } from "../handoff.mjs";

const CLI = fileURLToPath(new URL("../hashsmith.mjs", import.meta.url));

const gitObject = (type, body) => Buffer.concat([Buffer.from(`${type} ${body.length}\0`), body]);
// An index (version 2) of [name, blob sha] rows, stat data left at zero.
function indexFile(rows) {
  const entry = ([f, sha]) => {
    const e = Buffer.alloc(Math.ceil((62 + f.length + 1) / 8) * 8);
    e.writeUInt32BE(0o100644, 24);
    sha.copy(e, 40);
    e.writeUInt16BE(f.length, 60);
    e.write(f, 62);
    return e;
  };
  const head = Buffer.alloc(12);
  head.write("DIRC");
  head.writeUInt32BE(2, 4);
  head.writeUInt32BE(rows.length, 8);
  const body = Buffer.concat([head, ...rows.map(entry)]);
  return Buffer.concat([body, createHash("sha1").update(body).digest()]);
}
/** The index holding these files as they are on disk now, their blobs written too. */
function indexOf(dir, names) {
  return indexFile(
    [...names].sort().map(f => {
      const raw = gitObject("blob", readFileSync(join(dir, f)));
      const sha = createHash("sha1").update(raw).digest("hex");
      mkdirSync(join(dir, ".git/objects", sha.slice(0, 2)), { recursive: true });
      writeFileSync(join(dir, ".git/objects", sha.slice(0, 2), sha.slice(2)), deflateSync(raw));
      return [f, Buffer.from(sha, "hex")];
    }),
  );
}

// A repository with one commit on main, also at origin/main, written object by object: tests never
// run a git write. `files`: top-level names only.
function fixtureCommit(files, { branch = "main", config = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "hashsmith-handoff-"));
  const put = (path, body) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  };
  const object = (type, body) => {
    const raw = gitObject(type, body);
    const sha = createHash("sha1").update(raw).digest("hex");
    put(`.git/objects/${sha.slice(0, 2)}/${sha.slice(2)}`, deflateSync(raw));
    return sha;
  };
  const blobs = Object.keys(files).sort().map(f => [f, Buffer.from(object("blob", Buffer.from(files[f])), "hex")]);
  const tree = object("tree", Buffer.concat(blobs.map(([f, sha]) => Buffer.concat([Buffer.from(`100644 ${f}\0`), sha]))));
  const index = indexFile(blobs);
  const who = "T <t@example.com> 1700000000 +0000";
  const commit = object("commit", Buffer.from(`tree ${tree}\nauthor ${who}\ncommitter ${who}\n\nfirst\n`));
  put(".git/HEAD", `ref: refs/heads/${branch}\n`);
  put(`.git/refs/heads/${branch}`, `${commit}\n`);
  put(".git/refs/remotes/origin/main", `${commit}\n`);
  put(".git/index", index);
  put(".git/config", "[core]\n\trepositoryformatversion = 0\n\tbare = false\n");
  for (const [f, body] of Object.entries(files)) put(f, body);
  put("hashsmith.json", JSON.stringify({ hashops: { project_key: "ACME" }, repo: { base_branch: "main", ...config } }));
  const home = mkdtempSync(join(tmpdir(), "hashsmith-home-"));
  const run = (args, input = "") => {
    const r = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8", input, env: { ...process.env, HOME: home } });
    return { status: r.status, out: r.stdout.startsWith("{") ? JSON.parse(r.stdout) : null, raw: r.stdout + r.stderr };
  };
  return { dir, home, put, run };
}

const facts = () => ({
  changed: [{ path: "src/a.ts", what: "adds the card" }],
  verify: ["Open /home → the card shows"],
  checks: [{ check: "unit tests", result: "pass", evidence: "12 passed" }],
  pr: { title: "Leave card", body: "Adds it." },
  commit: { type: "feat", summary: "leave card", body: "Shows the balance." },
});
const at = { branch: "ai/ACME-12-leave-card", base: "main", sha: "abc1234", policy: "managed", ai: true };

describe("branchName", () => {
  it("is the keys and two to four words of the title", () => {
    assert.equal(branchName(["ACME-12"], "Show the leave balance on the dashboard page").branch, "ai/ACME-12-show-leave-balance-dashboard");
    assert.equal(branchName(["ACME-12", "ACME-13"], "Fix Café's menu").branch, "ai/ACME-12-ACME-13-fix-cafes-menu");
  });
  it("lets nothing of the title into a command", () => {
    assert.match(branchName(["ACME-1"], "x; rm -rf / $(whoami) `id` \n--force").branch, /^ai\/ACME-1-[a-z0-9-]+$/);
    assert.equal(branchName(["ACME-1"], "修复").branch, "ai/ACME-1-change");
  });
  it("numbers a name that is taken, and rejects anything but ticket keys", () => {
    assert.equal(branchName(["ACME-1"], "fix menu", ["ai/ACME-1-fix-menu", "ai/ACME-1-fix-menu-2"]).branch, "ai/ACME-1-fix-menu-3");
    assert.equal(branchName([], "Fix the menu").branch, "ai/fix-menu", "a change with no ticket");
    assert.match(branchName(["--force"], "x").error, /ticket keys/);
  });
});

describe("riskPaths", () => {
  const patch = (path, lines = 1) => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -0,0 +1,${lines} @@\n${"+x\n".repeat(lines)}`;
  it("names the area of a risky path", () => {
    for (const [path, area] of [
      ["src/auth/login-form.tsx", "login"],
      ["src/lib/userRoles.ts", "permissions"],
      ["src/billing/total.ts", "payments"],
      ["config/secrets.ts", "secrets"],
      ["supabase/migrations/1_x.sql", "database migration"],
      ["prisma/schema.prisma", "database migration"],
    ]) {
      const r = riskPaths(patch(path));
      assert.equal(r.careful, true, path);
      assert.deepEqual(r.risky, [{ path, area }]);
    }
  });
  it("leaves ordinary code, tests and prose alone", () => {
    for (const path of ["src/components/Card.tsx", "src/author-list.ts", "src/auth/__tests__/login.test.ts", "docs/auth.md"]) assert.equal(riskPaths(patch(path)).careful, false, path);
  });
  it("counts size without lock files", () => {
    assert.equal(riskPaths(patch("src/a.ts", QUICK_LIMIT.lines)).large, false);
    assert.equal(riskPaths(patch("src/a.ts", QUICK_LIMIT.lines + 1)).careful, true);
    assert.equal(riskPaths(patch("package-lock.json", 5000)).careful, false);
    assert.equal(riskPaths(Array.from({ length: QUICK_LIMIT.files + 1 }, (_, i) => patch(`src/f${i}.ts`)).join("")).large, true);
  });
  it("sees a rename out of a risky path, and content that looks like a header", () => {
    assert.equal(riskPaths("diff --git a/src/auth/x.ts b/src/x.ts\nsimilarity index 100%\nrename from src/auth/x.ts\nrename to src/x.ts\n").careful, true);
    assert.deepEqual(patchFiles("diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n--- old\n+++ new\n").map(f => [f.path, f.lines]), [["a.ts", 2]]);
  });
});

describe("handoffNote", () => {
  it("writes every section, with the keys in the commit subject", () => {
    const r = handoffNote(["ACME-12"], { ...facts(), changelog: 'added under Unreleased — "New card."', left: ["apply the migration"] }, at);
    assert.equal(r.overall, "green");
    assert.equal(r.commit_message, "feat: leave card (ACME-12)\n\nShows the balance.");
    const order = ["Handoff (Hashsmith) — branch ai/ACME-12-leave-card, at abc1234", "What changed", "How to verify", "Verification: green", "Left for the developer", "Draft PR description", "Closes ACME-12.", "Commit message\nfeat: leave card (ACME-12)", "Changelog: added", "Git\n"].map(s => r.note.indexOf(s));
    assert.ok(order.every((n, i) => n > (order[i - 1] ?? -1)), String(order));
    assert.match(r.note, /moves to QA when the PR is merged/);
  });
  it("is red on a failed check; blocked and pre-existing are named, not red", () => {
    const withCheck = result => handoffNote(["ACME-12"], { ...facts(), checks: [{ check: "lint", result, evidence: "e" }] }, at);
    assert.equal(withCheck("fail").overall, "red");
    assert.equal(withCheck("pre-existing").overall, "green");
    assert.equal(withCheck("blocked").blocked, 1);
    assert.match(withCheck("blocked").note, /1 blocked \(not verified\)/);
  });
  it("never writes the keys twice, and says the truth about a base-branch change", () => {
    const f = facts();
    f.commit.summary = "leave card (ACME-12)";
    assert.match(handoffNote(["ACME-12", "ACME-13"], f, at).commit_message, /^feat: leave card \(ACME-12, ACME-13\)\n/);
    assert.match(handoffNote(["ACME-12"], facts(), { ...at, branch: "main", ai: false }).note, /created no branch and ran no git write\. The change is on main/);
  });
  it("adds every key the PR title lacks, matching whole keys only", () => {
    const title = (keys, t) => /Draft PR description\n(.*)/.exec(handoffNote(keys, { ...facts(), pr: { title: t, body: "b" } }, at).note)[1];
    assert.equal(title(["ACME-12", "ACME-15"], "Fix for ACME-120 and ACME-3"), "Fix for ACME-120 and ACME-3 (ACME-12, ACME-15)");
    assert.equal(title(["ACME-12", "ACME-15"], "Card ACME-12"), "Card ACME-12 (ACME-15)");
    assert.equal(title(["ACME-12"], "Card (ACME-12)"), "Card (ACME-12)");
  });
  it("names every missing fact at once", () => {
    const { error } = handoffNote(["ACME-12"], { commit: { type: "feature" } }, at);
    for (const k of ["changed", "verify", "checks", "pr must", "commit must"]) assert.ok(error.includes(k), k);
    assert.match(handoffNote(["ACME-12"], null, at).error, /JSON object/);
  });
});

describe("CLI: branch-name, save-patch, handoff-note", () => {
  it("branch-name takes the title on stdin and only this project's keys", () => {
    const { run } = fixtureCommit({ "a.ts": "1\n" });
    assert.equal(run(["branch-name", "ACME-1"], "Fix the menu").out.branch, "ai/ACME-1-fix-menu");
    assert.ok(run(["branch-name", "OTHER-1"], "x").out.error);
  });
  it("save-patch keeps changed and new files, leaves out excluded and env ones, and never touches the index", () => {
    const { dir, home, put, run } = fixtureCommit({ "a.ts": "1\n", "b.ts": "1\n" }, { branch: "ai/ACME-1-fix" });
    const staged = () => spawnSync("git", ["ls-files", "-s"], { cwd: dir, encoding: "utf8" }).stdout;
    const before = staged();
    assert.match(before, /a\.ts\n.*b\.ts/);
    put("a.ts", "2\n");
    put("b.ts", "2\n");
    put("new.ts", "n\n");
    put(".env.local", "TOKEN=do-not-read\n");
    const r = run(["save-patch", "ACME-1", "--exclude", "b.ts", "--exclude", "hashsmith.json"]);
    assert.equal(r.status, 0, r.raw);
    assert.deepEqual(r.out.files.sort(), ["a.ts", "new.ts"]);
    assert.deepEqual(r.out.skipped, [".env.local"]);
    assert.equal(r.out.path, join(home, ".hashsmith", "projects", "ACME", "handoffs", "ai-ACME-1-fix.patch"));
    const patch = readFileSync(r.out.path, "utf8");
    assert.match(patch, /\+\+\+ b\/new\.ts/);
    assert.doesNotMatch(patch, /do-not-read|b\/b\.ts/);
    assert.match(patch, /-1\n\+2/);
    assert.equal(staged(), before, "nothing was staged");
  });
  it("save-patch never shows an env file's content through a rename, and keeps the other half", () => {
    const body = "SECRET_KEY=hunter2real\nA=1\nB=2\nC=3\nD=4\n";
    const { dir, put, run } = fixtureCommit({ ".env": body, "config.txt": body }, { branch: "ai/ACME-1-fix" });
    rmSync(join(dir, ".env"));
    rmSync(join(dir, "config.txt"));
    put(".env.example", body.replace("hunter2real", ""));
    // Staged by hand-written index: only the new name is in it.
    put(".git/index", indexOf(dir, [".env.example"]));
    const r = run(["save-patch", "ACME-1"]);
    assert.equal(r.status, 0, r.raw);
    assert.ok(r.out.skipped.includes(".env"));
    assert.ok(r.out.files.includes("config.txt"));
    const patch = readFileSync(r.out.path, "utf8");
    assert.doesNotMatch(patch, /rename from|a\/\.env\n/);
    assert.match(patch, /deleted file mode 100644\n.*\n--- a\/config\.txt/);
  });
  it("save-patch fails on a path that names no changed file, given or excluded", () => {
    const { put, run } = fixtureCommit({ "a.ts": "1\n" }, { branch: "ai/ACME-1-fix" });
    put("a.ts", "2\n");
    assert.match(run(["save-patch", "--quick", "--", "a.ts", "auth/login.ts"]).out.error, /no changed file at auth\/login\.ts/);
    assert.match(run(["save-patch", "ACME-1", "--exclude", "b.ts"]).out.error, /no changed file at b\.ts/);
    assert.deepEqual(run(["save-patch", "--quick", "--", "./a.ts"]).out.files, ["a.ts"]);
  });
  it("save-patch --quick takes the named files only and says when they are risky", () => {
    const { put, run } = fixtureCommit({ "a.ts": "1\n", "login.ts": "1\n" });
    put("a.ts", "2\n");
    put("login.ts", "2\n");
    const safe = run(["save-patch", "--quick", "--", "a.ts"]);
    assert.deepEqual([safe.out.files, safe.out.risk.careful], [["a.ts"], false], safe.raw);
    assert.equal(run(["save-patch", "--quick", "--", "a.ts", "login.ts"]).out.risk.careful, true);
    assert.match(run(["save-patch", "--quick"]).out.error, /usage/);
    assert.match(run(["save-patch", "--quick", "--", "nothing.ts"]).out.error, /no changed file at nothing\.ts/);
  });
  it("handoff-note reads the branch from git, not from the facts", () => {
    const { run } = fixtureCommit({ "a.ts": "1\n" }, { branch: "ai/ACME-1-fix" });
    const r = run(["handoff-note", "ACME-1"], JSON.stringify({ ...facts(), branch: "main" }));
    assert.equal(r.status, 0, r.raw);
    assert.match(r.out.note, /^Handoff \(Hashsmith\) — branch ai\/ACME-1-fix, at [0-9a-f]{7}/);
    assert.ok(run(["handoff-note", "ACME-1"], "not json").out.error);
  });
});

describe("CLI: a change with no ticket", () => {
  const offConfig = { version: 1, board: { mode: "off" }, repo: { base_branch: "main" } };
  const run = (dir, args, input = "", home = mkdtempSync(join(tmpdir(), "hashsmith-home-"))) => {
    const r = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8", input, env: { ...process.env, HOME: home } });
    return args[0] === "steps" ? r.stdout : JSON.parse(r.stdout);
  };
  const repoWith = config => {
    const made = fixtureCommit({ "a.txt": "one\n" });
    const dir = typeof made === "string" ? made : made.dir;
    writeFileSync(join(dir, "hashsmith.json"), JSON.stringify(config));
    return dir;
  };
  it("board off: check-config points to the guide, and the whole flow needs no project key", () => {
    const dir = repoWith(offConfig);
    const check = run(dir, ["check-config"]);
    assert.equal(check.ok, true, JSON.stringify(check));
    assert.equal(check.board, "off");
    assert.match(readFileSync(check.follow, "utf8"), /^# No board/);
    assert.equal(run(dir, ["branch-name"], "Fix the menu").branch, "ai/fix-menu");
    assert.equal(run(dir, ["branch-name", "PROJ-7"], "Fix the menu").branch, "ai/PROJ-7-fix-menu", "another tracker's key");
    assert.match(run(dir, ["branch-name", "$(x)"], "Fix").error, /ticket keys/);
    writeFileSync(join(dir, "a.txt"), "two\n");
    const saved = run(dir, ["save-patch", "--quick", "--", "a.txt"]);
    assert.deepEqual(saved.files, ["a.txt"], JSON.stringify(saved));
    assert.ok(saved.path.includes(`/projects/${check.project_folder}/quick/`));
    assert.match(run(dir, ["steps", "work"]), /^# work, normal speed, no ticket/);
  });
  it("board on: only --no-ticket drops the ticket, and another project's key is still refused", () => {
    const dir = repoWith({ hashops: { project_key: "ACME" }, repo: { base_branch: "main" } });
    assert.match(run(dir, ["branch-name", "PROJ-7"], "Fix").error, /ACME-12/);
    assert.match(run(dir, ["branch-name"], "Fix").error, /ACME-12/);
    assert.equal(run(dir, ["branch-name", "--no-ticket"], "Fix the menu").branch, "ai/fix-menu");
    assert.doesNotMatch(run(dir, ["steps", "work"]), /no ticket\n/);
    assert.match(run(dir, ["steps", "work", "--speed", "careful", "--no-ticket"]), /^# work, careful speed, no ticket/);
  });
});
