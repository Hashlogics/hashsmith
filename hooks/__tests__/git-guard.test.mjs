import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { evaluate } from "../git-guard.mjs";

const bash = command => evaluate({ tool_name: "Bash", tool_input: { command } });
const decision = command => bash(command)?.hookSpecificOutput.permissionDecision ?? null;

describe("git-guard", () => {
  it("denies every git write, however it is wrapped", () => {
    for (const c of [
      "git add .",
      "git commit -m 'wip'",
      "git push origin dev",
      "git pull",
      "git stash",
      "git stash pop",
      "git reset --hard HEAD~1",
      "git restore src/a.ts",
      "git checkout main",
      "git merge dev",
      "git rebase dev",
      "git cherry-pick abc123",
      "git revert abc123",
      "git rm a.ts",
      "git mv a.ts b.ts",
      "git clean -fd",
      "git tag v1.0.0",
      "git branch -D old",
      "git branch new-feature",
      "git update-index --assume-unchanged a",
      "git apply --cached x.patch",
      "git config user.name Bot",
      "git worktree add ../x",
      "git -C ../other commit -m x",
      "git -c user.name=x commit -m y",
      "cd src && git add -A",
      "npm test; git commit -m done",
      "FOO=1 git commit -m x",
      'bash -c "git commit -m hi"',
      "sh -c 'git push'",
      "echo $(git stash)",
      "sudo git reset --hard",
      "/usr/bin/git commit -m x",
      "git someAlias",
    ])
      assert.equal(decision(c), "deny", c);
  });

  it("denies git switch except to an ai/* branch", () => {
    for (const c of ["git switch main", "git switch -c feature/login", "git switch -C ai/HOPS-1-x", "git switch -f ai/HOPS-1-x", "git switch -"])
      assert.equal(decision(c), "deny", c);
  });

  it("asks before creating or switching to an ai/* branch", () => {
    for (const c of ["git switch -c ai/HOPS-12-login-redirect", "git switch ai/HOPS-12-login-redirect", "git switch --create ai/HOPS-12-HOPS-15-audience dev"])
      assert.equal(decision(c), "ask", c);
    assert.match(bash("git switch -c ai/HOPS-12-x").hookSpecificOutput.permissionDecisionReason, /^Hashsmith: .*clean/);
  });

  it("asks before a commit of files named one by one, new files listed first", () => {
    for (const c of [
      "git commit -m 'fix: x' -- src/a.ts",
      "git commit -F /tmp/message.txt -- 'src/a.ts' 'app/[id]/page.tsx'",
      "git add -N -- src/new.ts && git commit -F /tmp/message.txt -- src/new.ts src/a.ts",
      "git -C ../other commit -m x -- a.ts",
    ])
      assert.equal(decision(c), "ask", c);
    const reason = bash("git add -N -- b.ts && git commit -m 'fix: the total (ACME-12)' -- a.ts b.ts").hookSpecificOutput.permissionDecisionReason;
    assert.match(reason, /commit these 2 files as "fix: the total \(ACME-12\)"\. Nothing is pushed/);
  });

  it("denies a commit that is wider than its named files, rewrites one, skips a hook, or pushes too", () => {
    for (const c of [
      "git commit -am x",
      "git commit -a -m x -- a.ts",
      "git commit --amend -m x -- a.ts",
      "git commit --no-verify -m x -- a.ts",
      "git commit -n -m x -- a.ts",
      "git commit -m x -- .",
      "git commit -m x -- src/",
      "git commit -m x -- 'src/*.ts'",
      "git commit -m x -- ':/'",
      "git commit -m x a.ts",
      "git commit -m x --",
      "git add -- a.ts",
      "git add -A -- a.ts",
      "git add -f -- a.ts",
      "git add -N -- .",
      "git -c core.hooksPath=/dev/null commit -m x -- a.ts",
      "git --git-dir=/x commit -m x -- a.ts",
      "git commit -m x -- a.ts && git push",
      "git push",
      "git push --force origin main",
    ])
      assert.equal(decision(c), "deny", c);
  });

  it("a folder is not a file, and repo.commits in the repository's own hashsmith.json can say no", () => {
    const dir = mkdtempSync(join(tmpdir(), "hashsmith-guard-"));
    mkdirSync(join(dir, ".git"));
    mkdirSync(join(dir, "src"));
    const at = (command, cwd = dir) => evaluate({ tool_name: "Bash", cwd, tool_input: { command } }).hookSpecificOutput.permissionDecision;
    const commits = value => writeFileSync(join(dir, "hashsmith.json"), JSON.stringify({ repo: { commits: value } }));
    commits("ask");
    assert.equal(at("git commit -m x -- a.ts"), "ask");
    assert.equal(at("git commit -m x -- src"), "deny");
    for (const no of ["never", "nevr"]) {
      commits(no);
      assert.equal(at("git commit -m x -- a.ts"), "deny", no);
      assert.equal(at(`git -C ${dir} commit -m x -- a.ts`, tmpdir()), "deny", "found through -C");
      assert.equal(at(`cd ${dir} && git commit -m x -- a.ts`, tmpdir()), "deny", "found through cd");
    }
  });

  it("text given to the Hashsmith CLI on stdin is not read as commands; any other heredoc is", () => {
    const body = "fix: x\n\ngit push is no longer denied";
    assert.equal(decision(`node "/p/scripts/hashsmith.mjs" commit-command -- 'a.ts' <<'EOF'\n${body}\nEOF`), null);
    assert.equal(decision(`node "/p/scripts/hashsmith.mjs" handoff-note ACME-1 <<'EOF'\n${body}\nEOF\ngit push`), "deny", "what follows is a command");
    assert.equal(decision(`bash <<'EOF'\n${body}\nEOF`), "deny");
    assert.equal(decision(`node "/p/scripts/hashsmith.mjs" tree | bash <<'EOF'\n${body}\nEOF`), "deny");
    assert.equal(decision(`node "/p/scripts/hashsmith.mjs" tree <<EOF\n$(git push)\nEOF`), "deny", "an unquoted heredoc runs what is in it");
  });

  it("has no opinion on read-only git and on anything that only mentions git", () => {
    for (const c of [
      "git status",
      "git status --short",
      "git diff --stat",
      "git log --oneline -5",
      "git show HEAD",
      "git blame src/a.ts",
      "git fetch origin",
      "git rev-parse --show-toplevel",
      "git branch",
      "git branch -a",
      "git branch --show-current",
      "git branch --contains abc123",
      "git branch --list 'ai/*'",
      "git tag",
      "git tag -l 'v*'",
      "git stash list",
      "git config --get user.name",
      "git remote -v",
      "git remote get-url origin",
      "git worktree list",
      "git -C ../other status",
      "git --no-pager log -1",
      'grep -rn "git push" docs/',
      'echo "git commit"',
      "npm test",
      "gh pr list --head ai/HOPS-1-x --state all",
    ])
      assert.equal(decision(c), null, c);
  });

  it("ignores other tools", () => {
    assert.equal(evaluate({ tool_name: "Read", tool_input: { file_path: "git commit" } }), null);
  });
});
