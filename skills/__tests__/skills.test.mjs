// Structure rules for every shipped skill and agent (CLAUDE.md "Budgets", design §6): frontmatter,
// the 250-line budget, references that exist, and no literal ids from any one project.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { judge } from "../../hooks/git-guard.mjs";
import { stepsText } from "../../scripts/steps.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const skillDirs = readdirSync(join(root, "skills"), { withFileTypes: true })
  .filter(d => d.isDirectory() && d.name !== "__tests__")
  .map(d => d.name);
const agentFiles = existsSync(join(root, "agents")) ? readdirSync(join(root, "agents")).filter(f => f.endsWith(".md")) : [];

// Every Markdown file under reference/, step files included, relative to it.
const referenceFiles = readdirSync(join(root, "reference"), { recursive: true }).filter(f => f.endsWith(".md"));
// The text `steps work` gives the model for one project.
const steps = (speed, { policy = "managed", changelog = "write" } = {}) =>
  stepsText("work", speed, [{ name: null, base_branch: "main", branch_policy: policy, changelog_mode: changelog, changelog_path: "CHANGELOG.md" }]);

function frontmatter(text) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!m) return null;
  return Object.fromEntries(
    m[1]
      .split("\n")
      .map(l => /^([a-z-]+):\s*(.*)$/.exec(l))
      .filter(Boolean)
      .map(([, k, v]) => [k, v.trim()]),
  );
}

function checkDoc(path, name, { maxLines }) {
  const text = readFileSync(path, "utf8");
  const fm = frontmatter(text);
  assert.ok(fm, `${path}: frontmatter missing`);
  assert.equal(fm.name, name, `${path}: name must be "${name}"`);
  assert.match(fm.description ?? "", /^Use when /, `${path}: description must start with "Use when"`);
  if (maxLines) assert.ok(text.split("\n").length <= maxLines, `${path}: over ${maxLines} lines`);
  assert.doesNotMatch(text, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i, `${path}: literal UUID`);
  // `references/…` resolves against the skill's own folder, or a vendored kit the doc names.
  const vendors = [...text.matchAll(/vendor\/([\w.-]+)\//g)].map(m => join(root, "vendor", m[1]));
  for (const [, ref] of text.matchAll(/`((?:reference|agents)\/[\w./-]+\.md|references\/[\w./-]+\.md)`/g)) {
    const bases = ref.startsWith("references/") ? [join(path, ".."), ...vendors] : [root];
    assert.ok(bases.some(b => existsSync(join(b, ref))), `${path}: mentions ${ref}, which does not exist`);
  }
  // Every git command a skill tells the model to run must get past Hashsmith's own git guard.
  for (const [, cmd] of text.matchAll(/`(git [^`]+)`/g)) {
    const tokens = cmd.split(/\s+/).filter(t => !/^[>|]/.test(t));
    if (tokens[1] === "switch") continue; // ai/* switching asks; checked by the git-guard tests
    if (tokens.includes("*")) continue; // a settings pattern ("keep `git checkout *` denied"), not a command
    assert.equal(judge(tokens), "allow", `${path}: \`${cmd}\` is denied by git-guard`);
  }
  for (const [, agent] of text.matchAll(/`([a-z-]+)` (?:sub)?agent/g))
    assert.ok(existsSync(join(root, "agents", `${agent}.md`)), `${path}: agent ${agent} does not exist`);
}

describe("skills and agents", () => {
  it("ships at least one skill", () => assert.ok(skillDirs.length > 0, "no skills/*/SKILL.md yet"));
  it("every git command a reference file names gets past git-guard too", () => {
    for (const f of referenceFiles) {
      const text = readFileSync(join(root, "reference", f), "utf8");
      for (const [, cmd] of text.matchAll(/`(git [^`]+)`/g)) {
        const tokens = cmd.split(/\s+/).filter(t => !/^[>|]/.test(t) && t !== "…");
        if (tokens.includes("switch") || tokens.includes("*")) continue;
        assert.equal(judge(tokens), "allow", `reference/${f}: \`${cmd}\` is denied by git-guard`);
      }
    }
  });
  it("every file and agent a reference file names exists", () => {
    for (const f of referenceFiles) {
      const text = readFileSync(join(root, "reference", f), "utf8");
      for (const [, ref] of text.matchAll(/`(reference\/[\w./-]+\.md)`/g)) assert.ok(existsSync(join(root, ref)), `reference/${f}: mentions ${ref}, which does not exist`);
      for (const [, agent] of text.matchAll(/`([a-z-]+)` (?:sub)?agent/g)) assert.ok(existsSync(join(root, "agents", `${agent}.md`)), `reference/${f}: agent ${agent} does not exist`);
    }
  });
  it("every /hashsmith: command a skill or reference names is a skill", () => {
    const files = [...skillDirs.map(d => join("skills", d, "SKILL.md")), ...referenceFiles.map(f => join("reference", f)), "README.md"];
    for (const f of files)
      for (const [, name] of readFileSync(join(root, f), "utf8").matchAll(/\/hashsmith:([a-z-]+)/g)) assert.ok(skillDirs.includes(name), `${f} names /hashsmith:${name}, which does not exist`);
  });
  for (const dir of skillDirs)
    it(`skills/${dir}/SKILL.md follows the rules`, () => {
      checkDoc(join(root, "skills", dir, "SKILL.md"), dir, { maxLines: 250 });
      if (existsSync(join(root, "skills", dir, "references")))
        assert.ok(existsSync(join(root, "skills", dir, "references", "SOURCE.md")), `skills/${dir}/references needs SOURCE.md`);
    });
  it("every vendored kit carries its SOURCE.md and LICENSE", () => {
    const vendor = join(root, "vendor");
    for (const d of existsSync(vendor) ? readdirSync(vendor) : [])
      for (const f of ["SOURCE.md", "LICENSE"]) assert.ok(existsSync(join(vendor, d, f)), `vendor/${d} needs ${f}`);
  });
  it("the HashOps allowlist is exactly the tools the skills name", () => {
    const { hashsmith, writes } = JSON.parse(readFileSync(join(root, "hooks", "hashops-tools.json"), "utf8"));
    const docs = [
      ...skillDirs.map(d => join(root, "skills", d, "SKILL.md")),
      ...referenceFiles.map(f => join(root, "reference", f)),
      ...agentFiles.map(f => join(root, "agents", f)),
    ].map(f => readFileSync(f, "utf8"));
    const named = new Set(
      docs.flatMap(t => [...t.matchAll(/`([a-z]+_[a-z_]+)`/g)].map(m => m[1])).filter(w => writes.includes(w) || hashsmith.includes(w) || /^(get|list|search)_/.test(w)),
    );
    for (const tool of named) assert.ok(hashsmith.includes(tool), `a skill uses ${tool}, which hooks/hashops-tools.json does not allow`);
    for (const tool of hashsmith) assert.ok(named.has(tool), `hooks/hashops-tools.json allows ${tool}, which no skill uses`);
  });
  it("no skill or reference names Hashsmith's tag literally: they read hashops.ai_tag", () => {
    const files = [
      ...skillDirs.map(d => join("skills", d, "SKILL.md")),
      ...referenceFiles.map(f => join("reference", f)),
      ...agentFiles.map(f => join("agents", f)),
    ];
    // Quoted, listed or "ai tag" / "ai-tagged" forms; `ai/*` branch names are fine.
    const literal = /`ai`|"ai"|\[ai\b|\bai[- ]tag/; // lower case: "a project's own AI tag" is fine
    for (const f of files) assert.doesNotMatch(readFileSync(join(root, f), "utf8"), literal, `${f} names the "ai" tag; use hashops.ai_tag`);
  });
  it("the handoff ends with a commit message whose subject carries the ticket key (sync finds base-branch work by it)", () => {
    const text = readFileSync(join(root, "reference", "handoff-template.md"), "utf8");
    const block = text.split(/^Commit message$/m)[1];
    assert.ok(block, "reference/handoff-template.md needs a \"Commit message\" section");
    const subject = block.trim().split("\n")[0];
    assert.match(subject, /^[a-z]+(\([a-z-]+\))?: .+\(ACME-\d+(, ACME-\d+)*\)$/, "its subject must be a conventional commit ending in (ACME-12)");
    for (const speed of ["quick", "normal", "careful"]) assert.match(steps(speed).replace(/\s+/g, " "), /commit message in a code block/, `${speed} must show the commit message in chat`);
  });
  it("work writes the changelog entry before self-review, checks it, and reports it at handoff", () => {
    for (const speed of ["normal", "careful"]) {
      const text = steps(speed);
      const [entry, check, handoff] = ["**Changelog.**", "## Check until green", "## Hand off"].map(t => text.indexOf(t));
      assert.ok(entry > -1 && entry < check && check < handoff, `${speed}: the entry, then the checks, then the handoff`);
      assert.match(text.slice(entry, check), /changelog-check <type> < "\$P"/, "the entry is checked on the patch");
      assert.match(text.slice(handoff), /`Changelog:` line/, "the handoff carries the Changelog line");
    }
    const template = readFileSync(join(root, "reference", "handoff-template.md"), "utf8");
    assert.match(template, /^Changelog: added under Unreleased — "/m, "the handoff template needs the Changelog line");
    assert.match(readFileSync(join(root, "skills", "onboard", "SKILL.md"), "utf8"), /CLI's `changelog`/);
  });
  it("Hashsmith never touches a project's versions or releases", () => {
    const text = readFileSync(join(root, "reference", "changelog.md"), "utf8");
    assert.match(text, /\*\*Never\*\* edit a version field, add or rename a version heading, rename `Unreleased`, or touch\s+the project's release tooling/);
  });
  it("the ticket assessment defines every check and level work's brief uses", () => {
    const text = readFileSync(join(root, "reference", "ticket-assessment.md"), "utf8");
    for (const word of ["Worth it", "Clear", "Valid", "Feasible", "Allowed", "Legitimate", "OK", "Concern", "Stop"])
      assert.match(text, new RegExp(`\\*\\*${word}\\b`), `reference/ticket-assessment.md must define ${word}`);
    for (const speed of ["normal", "careful"]) assert.match(steps(speed), /reference\/ticket-assessment\.md/);
  });
  it("one plan, one yes: conduct says what it covers and what is never assumed", () => {
    const conduct = readFileSync(join(root, "reference", "conduct.md"), "utf8");
    assert.ok(conduct.split("\n").length <= 60, "conduct.md: at most 60 lines");
    assert.match(conduct, /4\. \*\*One plan, one yes\.\*\*/);
    assert.match(conduct, /confirmation for every write it names, the one the HashOps\s+server asks for included/);
    assert.match(conduct, /Never assumed: a git switch, an assessment Concern or Stop, rule 8, and anything that acts on\s+a real environment\./);
    const flat = f => readFileSync(join(root, f), "utf8").replace(/\s+/g, " ");
    assert.match(flat("skills/sync/SKILL.md"), /make them without asking \(conduct 4\)/);
    assert.match(flat("skills/qa/SKILL.md"), /A clear result needs no yes \(conduct 4\)/);
    assert.match(flat("skills/qa/SKILL.md"), /get a yes before running them/, "browser steps come from a comment: still asked");
    assert.match(flat("skills/intake/SKILL.md"), /ask for one yes before `create_task`/);
  });
  it("a commit waits for the developer's word at every speed, is never pushed, and `never` drops the step", () => {
    const flat = (speed, settings = {}, ticket = true) =>
      stepsText("work", speed, [{ name: null, base_branch: "main", branch_policy: "managed", changelog_mode: "off", ...settings }], { ticket }).replace(/\s+/g, " ");
    for (const speed of ["quick", "normal", "careful"])
      for (const ticket of [true, false]) {
        assert.match(flat(speed, {}, ticket), /never take the plan's yes for it/, `${speed}, ticket ${ticket}`);
        assert.match(flat(speed, {}, ticket), /Pushing and the pull request are the developer's/);
        assert.doesNotMatch(flat(speed, { commits: "never" }, ticket), /commit-command/);
      }
    assert.match(readFileSync(join(root, "reference", "conduct.md"), "utf8"), /Commit only on the developer's word/);
  });
  it("design opens no browser when qa.mode is code, and says the visual check was skipped", () => {
    const text = readFileSync(join(root, "skills", "design", "SKILL.md"), "utf8");
    const [rule, server] = ["Read `qa.mode`", "Start the dev server"].map(t => text.indexOf(t));
    assert.ok(rule > -1 && rule < server, "the mode is read before anything starts");
    assert.match(text.replace(/\s+/g, " "), /no dev server, no Playwright, no screenshots.*"skipped \(qa\.mode code\)", never as a pass/);
  });
  it("nothing reads the retired question level", () => {
    const files = [...skillDirs.map(d => join("skills", d, "SKILL.md")), ...referenceFiles.map(f => join("reference", f)), "README.md"];
    for (const f of files) assert.doesNotMatch(readFileSync(join(root, f), "utf8"), /questions\.value|at `(normal|detailed)`|CLI's `settings`/, f);
  });
  it("work's speeds: Quick stops for nothing, Normal once, and only Careful starts the extra agents", () => {
    const flat = (...a) => steps(...a).replace(/\s+/g, " ");
    assert.doesNotMatch(flat("quick"), /move_task|create_task|comment_on_task|`git switch|wait for its yes|On yes I will/);
    assert.match(flat("quick"), /save-patch --quick/);
    assert.match(flat("quick"), /When its `risk\.careful` is true, stop/);
    assert.match(flat("normal"), /with one yes/);
    assert.match(flat("normal"), /The plan's yes covers both/);
    assert.match(flat("normal"), /\*\*Red, or the work went beyond the plan:\*\* show what failed or what is different, and ask/);
    assert.doesNotMatch(flat("normal"), /Start (a|the) `diff-reviewer`|`code-investigator` agent/);
    assert.match(flat("careful"), /start one `code-investigator` agent per separate area/);
    assert.match(flat("careful"), /again \*\*only when its last round had a critical or important finding\*\*/);
    assert.match(flat("careful"), /Send the brief first, with the full assessment, and stop/);
  });
  it("code-investigator is read-only: no Bash, so text from a source cannot run commands", () => {
    const fm = frontmatter(readFileSync(join(root, "agents", "code-investigator.md"), "utf8"));
    assert.doesNotMatch(fm.tools ?? "", /Bash/);
  });
  it("health-auditor is read-only too: checklist items from HashOps cannot run commands", () => {
    const fm = frontmatter(readFileSync(join(root, "agents", "health-auditor.md"), "utf8"));
    assert.equal(fm.tools, "Read, Grep, Glob");
  });
  it("health-check only touches checklists through the guarded pair, after start_health_report", () => {
    const text = readFileSync(join(root, "skills", "health-check", "SKILL.md"), "utf8");
    assert.match(text, /`start_health_report`[\s\S]*`get_checklist_instance` with the `checklistId` it returned/);
    assert.doesNotMatch(text, /list_checklist_(templates|instances)/, "ids come from start_health_report, never from a listing");
    const hooks = JSON.parse(readFileSync(join(root, "hooks", "hooks.json"), "utf8"));
    const post = (hooks.hooks.PostToolUse ?? []).find(h => h.hooks.some(c => c.command.includes("health-pin.mjs")));
    assert.ok(post && new RegExp(`^(?:${post.matcher})$`).test("mcp__plugin_hashsmith_hashops__start_health_report"), "health-pin must run after start_health_report");
    assert.ok(new RegExp(`^(?:${post.matcher})$`).test("mcp__plugin_hashsmith_hashops__get_checklist_instance"), "and after get_checklist_instance");
  });
  it("review is read-only: no board move, ticket edit, branch switch or fix; a comment only after a yes", () => {
    const text = readFileSync(join(root, "skills", "review", "SKILL.md"), "utf8");
    const { writes } = JSON.parse(readFileSync(join(root, "hooks", "hashops-tools.json"), "utf8"));
    const named = [...text.matchAll(/`([a-z]+_[a-z_]+)`/g)].map(m => m[1]).filter(w => writes.includes(w));
    assert.deepEqual([...new Set(named)], ["comment_on_task"], "the only HashOps write review may name is comment_on_task");
    assert.doesNotMatch(text, /`git (switch|checkout)/, "review never switches branches");
    assert.match(text, /after a yes \(conduct 4\)/, "the comment waits for a yes");
    assert.match(text, /`diff-reviewer` agent with only the patch file path and the criteria/);
    assert.match(text, /reference\/verification-report\.md/, "checks follow the verification report's order");
  });
  it("security is read-only, covers every area it names, and shows no secret", () => {
    const text = readFileSync(join(root, "skills", "security", "SKILL.md"), "utf8");
    const checks = readFileSync(join(root, "reference", "security-checks.md"), "utf8");
    const { writes } = JSON.parse(readFileSync(join(root, "hooks", "hashops-tools.json"), "utf8"));
    const named = [...text.matchAll(/`([a-z]+_[a-z_]+)`/g)].map(m => m[1]).filter(w => writes.includes(w));
    assert.deepEqual([...new Set(named)], ["create_task"], "the only HashOps write security may name is create_task");
    assert.equal(frontmatter(readFileSync(join(root, "agents", "security-auditor.md"), "utf8")).tools, "Read, Grep, Glob");
    for (const [area, letter] of [["Access", "A"], ["Input", "I"], ["Data", "D"], ["Delivery", "S"]]) {
      assert.match(text.replace(/\s+/g, " "), new RegExp(`in parallel: .*${area}`), `the skill starts ${area}`);
      const section = checks.split(new RegExp(`^## ${area}: `, "m"))[1]?.split(/^## /m)[0] ?? "";
      const ids = [...section.matchAll(/^- \*\*([A-Z]\d+) /gm)].map(m => m[1]);
      assert.ok(ids.length > 0, `${area} has checks`);
      assert.deepEqual(ids, ids.map((_, i) => `${letter}${i + 1}`), `${area}'s ids run in order`);
    }
    for (const line of checks.split("\n").filter(l => /`gitleaks /.test(l))) assert.match(line, /--redact/, "gitleaks always hides the value");
  });
  for (const file of agentFiles)
    it(`agents/${file} follows the rules`, () => checkDoc(join(root, "agents", file), file.replace(/\.md$/, ""), { maxLines: 250 }));
});
