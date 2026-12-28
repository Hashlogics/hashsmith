// `steps`: every setting picks its own text, and every file it can pick exists.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { PLANS, section, SPEEDS, stepFiles, stepsText } from "../steps.mjs";

const CLI = fileURLToPath(new URL("../hashsmith.mjs", import.meta.url));
const DIR = fileURLToPath(new URL("../../reference/steps/", import.meta.url));
const POLICIES = ["managed", "current", "confirm", ""];
const MODES = ["write", "commits", "off", ""];
const repo = (branch_policy, changelog_mode, name = null) => ({ name, base_branch: "main", branch_policy, changelog_mode, changelog_path: changelog_mode ? "CHANGELOG.md" : null });

describe("steps", () => {
  it("prints each step once for every speed, branch policy and changelog mode, and leaves no file unused", () => {
    const used = new Set();
    for (const speed of SPEEDS)
      for (const p of POLICIES)
        for (const m of MODES) {
          const files = stepFiles("work", speed, [repo(p, m)]).map(f => f.file);
          assert.equal(new Set(files).size, files.length, `${speed} ${p} ${m}`);
          files.forEach(f => used.add(`${f}.md`));
          assert.ok(stepsText("work", speed, [repo(p, m)]).length > 1000);
          assert.equal(files.filter(f => f.startsWith("changelog-")).length, 1);
          assert.equal(files.filter(f => f.startsWith("branch-")).length, speed === "quick" ? 0 : 1);
          const own = stepFiles("work", speed, [repo(p, m)], { ticket: false }).map(f => f.file);
          assert.equal(new Set(own).size, own.length);
          own.forEach(f => used.add(`${f}.md`));
          if (speed !== "quick") {
            const text = stepsText("work", speed, [repo(p, m)], { ticket: false });
            assert.doesNotMatch(text, /get_task|move_task|comment_on_task|update_task|list_tasks|ticket-state|handoff-note|lists\./, "no board step without a ticket");
          }
        }
    assert.deepEqual([...used].sort(), readdirSync(join(DIR, "work")).sort());
    assert.deepEqual(readdirSync(DIR), Object.keys(PLANS));
  });
  it("each setting gives its own text, and only that", () => {
    const text = (p, m) => stepsText("work", "normal", [repo(p, m)]);
    assert.match(text("managed", "off"), /git switch --no-track -c/);
    assert.match(text("", "off"), /git switch --no-track -c/, "unset is managed");
    assert.match(text("confirm", "off"), /confirms every branch switch/);
    assert.match(text("current", "off"), /works on the checked-out branch: never switch/);
    assert.doesNotMatch(text("current", "off"), /git switch --no-track/);
    assert.match(text("managed", "write"), /under `## Unreleased`/);
    assert.match(text("managed", "commits"), /builds it from the commit messages/);
    assert.match(text("managed", "off"), /Hashsmith keeps none here/);
    assert.match(text("managed", ""), /Not settled for this project yet/);
  });
  it("names the repositories of each variant at a workspace root, and adds its rules", () => {
    const text = stepsText("work", "normal", [repo("managed", "write", "api"), repo("current", "write", "web")], { workspace: true });
    assert.match(text, /For api:\n\n## Branch/);
    assert.match(text, /For web:\n\n## Branch/);
    assert.match(text, /For api, web:\n\n\*\*Changelog/);
    assert.match(text, /# Workspace mode/);
    assert.match(text, /## Everywhere/);
    assert.doesNotMatch(text, /\nnull/);
  });
  it("says to save the base branch first when none is set, where a patch and a handoff need it", () => {
    const none = { ...repo("managed", "off"), base_branch: "" };
    assert.match(stepsText("work", "normal", [none]), /before the plan, look it up .* save it in hashsmith\.json/);
    assert.doesNotMatch(stepsText("work", "quick", [none]), /save it in hashsmith\.json/);
  });
  it("section takes one heading's text", () => {
    assert.equal(section("## a\n1\n## b\n2", "a"), "## a\n1");
    assert.equal(section("## a", "c"), null);
  });
  it("the CLI prints text, from this project's hashsmith.json", () => {
    const dir = mkdtempSync(join(tmpdir(), "hashsmith-steps-"));
    for (const d of [".git/objects", ".git/refs/heads"]) mkdirSync(join(dir, d), { recursive: true });
    writeFileSync(join(dir, ".git/HEAD"), "ref: refs/heads/main\n");
    writeFileSync(join(dir, ".git/config"), "[core]\n\trepositoryformatversion = 0\n\tbare = false\n");
    writeFileSync(join(dir, "hashsmith.json"), JSON.stringify({ repo: { base_branch: "dev", branch_policy: "current" }, changelog: { mode: "off", path: "CHANGELOG.md" } }));
    const run = args => spawnSync(process.execPath, [CLI, "steps", ...args], { cwd: dir, encoding: "utf8" });
    const ok = run(["work"]);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /^# work, normal speed\n\nSettings: base branch "dev", branch policy current, changelog off/);
    assert.match(run(["work", "--speed", "quick"]).stdout, /^# work, quick speed/);
    for (const bad of [[], ["nope"], ["work", "--speed", "fast"], ["work", "extra"]]) assert.match(JSON.parse(run(bad).stdout).error, /^usage: steps/, String(bad));
  });
});
