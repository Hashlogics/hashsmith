// `steps <skill>`: the text of the steps that apply to this project, in order, so a setting picks
// the text and the model never picks a paragraph (design §6 work). Each variant is one file in
// reference/steps/<skill>/; this table is the only place that chooses between them.
import { readFileSync } from "node:fs";

export const SPEEDS = ["quick", "normal", "careful"];

const branchPolicy = s => s.branch_policy || "managed";
const ownBranch = s => (branchPolicy(s) === "current" ? "own-branch-current" : "own-branch-new");
const commit = s => (s.commits === "never" ? null : "commit");
const changelogMode = s => s.changelog_mode || "ask";

/** In order: a file name for every project, or a function of one repository's settings (null: no
 *  step). At a workspace root such a step appears once per variant, naming its repositories. */
export const PLANS = {
  work: {
    quick: ["quick", s => `changelog-${changelogMode(s)}`, "quick-finish", commit],
    normal: ["choose", "plan", "plan-normal", s => `branch-${branchPolicy(s)}`, "start", "implement", s => `changelog-${changelogMode(s)}`, "check", "check-normal", "handoff", commit, "finish"],
    careful: ["choose", "plan", "plan-careful", s => `branch-${branchPolicy(s)}`, "start", "implement", s => `changelog-${changelogMode(s)}`, "check", "check-careful", "handoff", commit, "finish"],
  },
};

/** The same speeds with no HashOps ticket: board.mode off, or `--no-ticket` for one change. */
export const NO_TICKET = {
  work: {
    quick: PLANS.work.quick,
    normal: ["own-plan", "plan-normal", ownBranch, "implement", s => `changelog-${changelogMode(s)}`, "own-check", "check-normal", "own-finish", commit],
    careful: ["own-plan", "plan-careful", ownBranch, "implement", s => `changelog-${changelogMode(s)}`, "own-check", "check-careful", "own-finish", commit],
  },
};

/** The step files for these repositories (`[{name, branch_policy, changelog_mode, …}]`, one with
 *  `name: null` outside a workspace), as [{file, repositories}] (null: everything). */
export function stepFiles(skill, speed, repositories, { ticket = true } = {}) {
  const plan = (ticket ? PLANS : NO_TICKET)[skill]?.[speed];
  if (!plan) return null;
  return plan.flatMap(step => {
    if (typeof step === "string") return [{ file: step, repositories: null }];
    const variants = new Map();
    for (const r of repositories) if (step(r) !== null) variants.set(step(r), [...(variants.get(step(r)) ?? []), r.name]);
    return [...variants].map(([file, names]) => ({ file, repositories: names[0] === null ? null : names }));
  });
}

/** One `## <title>` section of a Markdown text, without the next one. */
export function section(text, title) {
  const at = text.split("\n");
  const start = at.indexOf(`## ${title}`);
  if (start === -1) return null;
  const end = at.findIndex((l, i) => i > start && l.startsWith("## "));
  return at.slice(start, end === -1 ? undefined : end).join("\n").trim();
}

const readReference = path => readFileSync(new URL(`../reference/${path}`, import.meta.url), "utf8").trim();

/** The whole text `steps` prints. */
export function stepsText(skill, speed, repositories, { workspace = false, ticket = true, read = readReference } = {}) {
  const files = stepFiles(skill, speed, repositories, { ticket });
  if (!files) return null;
  const settings = r =>
    `${r.name === null ? "Settings" : r.name}: base branch ${r.base_branch ? JSON.stringify(r.base_branch) : speed === "quick" ? "not set" : "not set (before the plan, look it up as reference/config.md says, save it in hashsmith.json as repo.base_branch and run check-config: the patch and the handoff need it)"}, branch policy ${branchPolicy(r)}, changelog ${r.changelog_mode ? `${r.changelog_mode} (${JSON.stringify(r.changelog_path)})` : "not settled yet"}.`;
  const parts = [`# ${skill}, ${speed} speed${ticket || speed === "quick" ? "" : ", no ticket"}\n\n${repositories.map(settings).join("\n")}\n\nThese are all the steps, already chosen for this project's settings. Follow them in order.`];
  for (const { file, repositories: names } of files) {
    const body = read(`steps/${skill}/${file}.md`);
    parts.push(names ? `For ${names.join(", ")}:\n\n${body}` : body);
  }
  if (workspace) {
    const guide = read("workspace.md");
    parts.push(`# Workspace mode\n\nThis session is at a workspace root: these come on top of the steps above.\n\n${section(guide, "Everywhere")}\n\n${section(guide, skill)}`);
  }
  return parts.join("\n\n");
}
