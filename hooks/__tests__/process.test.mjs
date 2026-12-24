// Runs each hook as Claude Code does: a node process with the event JSON on stdin.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const hook = name => fileURLToPath(new URL(`../${name}`, import.meta.url));
const runHook = (name, event, env = {}) => {
  const r = spawnSync(process.execPath, [hook(name)], { input: JSON.stringify(event), encoding: "utf8", env: { ...process.env, ...env } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout) : null;
};

describe("hooks as processes", () => {
  it("the guards follow a call into an onboarded repository, and a session that started in one", () => {
    const top = mkdtempSync(join(tmpdir(), "hashsmith-guard-"));
    const home = mkdtempSync(join(tmpdir(), "hashsmith-home-"));
    for (const d of ["api/.git", "api/src", "other/.git", "notes"]) mkdirSync(join(top, d), { recursive: true });
    writeFileSync(join(top, "api", "hashsmith.json"), "{}");
    const git = (command, { project = top, cwd = project, session_id } = {}) =>
      runHook("git-guard.mjs", { tool_name: "Bash", tool_input: { command }, cwd, session_id }, { CLAUDE_PROJECT_DIR: project, HOME: home })?.hookSpecificOutput.permissionDecision ?? null;
    const env = (tool_name, tool_input, cwd = top) => runHook("env-guard.mjs", { tool_name, tool_input, cwd }, { CLAUDE_PROJECT_DIR: top, HOME: home })?.hookSpecificOutput.permissionDecision ?? null;
    assert.equal(git("git commit -m x", { cwd: join(top, "api") }), "deny", "the shell is in it");
    assert.equal(git("cd api && git push"), "deny");
    assert.equal(git("cd api/src; git push"), "deny");
    assert.equal(git("git -C ../api commit -m x", { project: join(top, "notes") }), "deny");
    assert.equal(env("Read", { file_path: join(top, "api", ".env") }), "deny");
    assert.equal(env("Bash", { command: "cat api/.env" }), "deny");
    assert.equal(git("cd other && git push"), null, "another project's git is its own");
    assert.equal(env("Bash", { command: "cat other/.env" }), null);
    // An old branch without hashsmith.json, in a session that started when it was there.
    const api = join(top, "api");
    assert.ok(runHook("session-start.mjs", { cwd: api, session_id: "s-1" }, { CLAUDE_PROJECT_DIR: api, HOME: home }));
    rmSync(join(api, "hashsmith.json"));
    assert.equal(git("git push", { project: api, session_id: "s-1" }), "deny");
    assert.equal(git("git push", { project: api, session_id: "s-2" }), null);
  });
  it("git-guard and env-guard only speak in Hashsmith projects; a broken hashsmith.json keeps them on", () => {
    const folder = (git, config) => {
      const dir = mkdtempSync(join(tmpdir(), "hashsmith-guard-"));
      if (git) mkdirSync(join(dir, ".git"));
      if (config !== undefined) writeFileSync(join(dir, "hashsmith.json"), config);
      mkdirSync(join(dir, "src"));
      return dir;
    };
    const cases = [
      ["a repository without hashsmith.json", folder(true), null],
      ["an onboarded repository", folder(true, '{"version": 1}'), "deny"],
      ["a broken hashsmith.json", folder(true, "<<<<<<< HEAD"), "deny"],
      ["an empty hashsmith.json", folder(true, ""), "deny"],
      ["a workspace root", folder(false, '{"repositories": {}}'), "deny"],
      ["a broken workspace file", folder(false, "{"), "deny"],
      ["a plain folder", folder(false), null],
      ["a plain folder whose hashsmith.json lacks (or misspells) repositories", folder(false, '{"repositorys": {}}'), "deny"],
    ];
    for (const [what, dir, expected] of cases) {
      const env = { CLAUDE_PROJECT_DIR: dir };
      const commit = runHook("git-guard.mjs", { tool_name: "Bash", tool_input: { command: "git commit -m x" } }, env);
      const read = runHook("env-guard.mjs", { tool_name: "Read", tool_input: { file_path: join(dir, ".env") } }, env);
      assert.equal(commit?.hookSpecificOutput.permissionDecision ?? null, expected, `git-guard: ${what}`);
      assert.equal(read?.hookSpecificOutput.permissionDecision ?? null, expected, `env-guard: ${what}`);
    }
    const sub = join(cases[1][1], "src");
    assert.equal(runHook("git-guard.mjs", { tool_name: "Bash", tool_input: { command: "git push" } }, { CLAUDE_PROJECT_DIR: sub }).hookSpecificOutput.permissionDecision, "deny", "from a subfolder");
  });
  it("git-guard denies a commit", () => {
    assert.equal(runHook("git-guard.mjs", { tool_name: "Bash", tool_input: { command: "git commit -m x" } }).hookSpecificOutput.permissionDecision, "deny");
  });
  it("env-guard denies reading .env", () => {
    assert.equal(runHook("env-guard.mjs", { tool_name: "Read", tool_input: { file_path: "/x/.env" } }).hookSpecificOutput.permissionDecision, "deny");
  });
  it("hashops-scope asks on a write before onboarding", () => {
    const out = runHook("hashops-scope.mjs", { tool_name: "mcp__plugin_hashsmith_hashops__create_task", tool_input: {}, cwd: "/" }, { CLAUDE_PROJECT_DIR: "/" });
    assert.equal(out.hookSpecificOutput.permissionDecision, "ask");
  });
  it("config-guard denies a token in hashsmith.json", () => {
    const out = runHook("config-guard.mjs", { tool_name: "Write", tool_input: { file_path: "hashsmith.json", content: "ghp_abcdefghijklmnopqrstuvwx" } });
    assert.equal(out.hookSpecificOutput.permissionDecision, "deny");
  });
  it("prints nothing when it has no opinion", () => {
    assert.equal(runHook("git-guard.mjs", { tool_name: "Bash", tool_input: { command: "git status" } }), null);
  });
  it("treats unparsable input as an empty event: no command, no opinion", () => {
    const r = spawnSync(process.execPath, [hook("git-guard.mjs")], { input: "not json", encoding: "utf8" });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, "");
  });
  it("session-start emits SessionStart context", () => {
    const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
    const out = runHook("session-start.mjs", { hook_event_name: "SessionStart", cwd: repoRoot }, {
      CLAUDE_PROJECT_DIR: repoRoot,
      HOME: mkdtempSync(join(tmpdir(), "hashsmith-home-")), // the hook writes ~/.hashsmith/last_seen_version
    });
    assert.equal(out.hookSpecificOutput.hookEventName, "SessionStart");
    assert.ok(out.systemMessage.startsWith("Hashsmith "));
  });
});
