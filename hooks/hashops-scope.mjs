#!/usr/bin/env node
// PreToolUse(mcp__.*): keep HashOps calls to what Hashsmith needs, on this project (design §10).
// 1. Hashsmith's own HashOps connection may call only the tools its skills use
//    (hashops-tools.json `hashsmith`); everything else is denied, whatever the permission mode. The
//    developer is often an admin, and the MCP offers every tool their permissions allow.
// 2. The MCP sees every project the developer can see, so a project_id, board_id or task_code that
//    is not the one in hashsmith.json turns the call into an ask that names the mismatch. The
//    Hashsmith feedback board (feedback-board.json) is the one exception, for reads and filing a
//    report (create_task) only; other writes there ask unless it is the session's own project.
//    A call naming only a task_id carries no project: RLS decides it. Before onboarding, reads
//    pass and writes ask. At a workspace root (the session folder itself holds a hashsmith.json
//    with `repositories`), the workspace's hashops block is the project, but only while every
//    listed repository agrees with it (workspaceProblems); otherwise every write asks. A
//    workspace file found any other way (at a repository's top) is never trusted.
// 3. In an onboarded repo, a HashOps write through another connection to the same server (for
//    example the developer's own "peoplemuster") asks: Hashsmith's guards do not cover it.
// 4. get_checklist_instance and set_checklist_item_status take only an id, so the project cannot
//    be checked from the input, and checklists also hold people's onboarding and offboarding. They
//    pass only for the health report start_health_report opened for this project in this session,
//    and its items (recorded by health-pin.mjs); any other id asks, reads included.
// A call that passes gets no opinion: RLS and the normal permission flow decide.
import { readFileSync } from "node:fs";
import { decide, isMain, projectDir, readConfig, readPins, readWorkspace, repoRoot, run, workspaceProblems } from "./lib.mjs";

const PREFIX = "mcp__plugin_hashsmith_hashops__";
const isRead = tool => /^(get|list|search|who)_/.test(tool);
const TASK_KEY = /^\s*([A-Za-z0-9]+)-\d+\s*$/;

function feedbackBoard() {
  try {
    return JSON.parse(readFileSync(new URL("./feedback-board.json", import.meta.url), "utf8"));
  } catch {
    return {};
  }
}
// Read at load: a missing or broken file makes the hook crash, and run() then asks (fail closed).
const TOOLS = JSON.parse(readFileSync(new URL("./hashops-tools.json", import.meta.url), "utf8"));

/** Set on a workspace config that scopeConfig read at the session folder: why it cannot be
 *  trusted ([] when it can). A workspace config without it is never trusted. */
export const PROBLEMS = Symbol("workspace problems");

/** The config that scopes this session: the repository's, or the session folder's workspace file
 *  (checked against its repositories). Any other folder outside a repository is not onboarded,
 *  whatever hashsmith.json it holds: session start keeps Hashsmith off there. */
export function scopeConfig(dir) {
  const root = repoRoot(dir);
  if (root) return readConfig(root);
  const ws = readWorkspace(dir);
  return ws ? { ...ws, [PROBLEMS]: workspaceProblems(dir, ws) } : null;
}

/** Why a scope config's hashops block cannot be trusted ([] when it can): only a workspace file
 *  read at the session folder, with every repository agreeing, is trusted. */
function untrusted(config) {
  if (!(config !== null && typeof config === "object" && "repositories" in config)) return [];
  return Array.isArray(config[PROBLEMS]) ? config[PROBLEMS] : ["it is not at the session folder"];
}

/** The hashops block that scopes this session, or {} when there is none to trust. */
export function trustedHashops(config) {
  if (config?.board?.mode === "off") return {}; // no board here: Hashsmith has no project to write to
  return (untrusted(config).length ? null : config?.hashops) ?? {};
}

/** The board steps a plan's yes covers (conduct 4): these go through without Claude Code's own prompt
 *  when the call names this project's ticket or board itself. A project's own deny and ask rules
 *  still win over a hook's allow. */
const ROUTINE = ["create_task", "update_task", "move_task", "comment_on_task"];
function routine(tool, input, h, key, ownKey) {
  if (!ROUTINE.includes(tool)) return false;
  const lists = Object.values(h.lists ?? {}).filter(Boolean);
  if (input.list_id && !lists.includes(input.list_id)) return false;
  if (tool === "create_task") return !!h.board_id && input.board_id === h.board_id;
  return !input.task_id && !!ownKey && key === ownKey; // a task_id names no project
}

/** Tools that take only an id: the argument, and the pin list it must be in. */
const PINNED = { get_checklist_instance: ["instance_id", "checklists"], set_checklist_item_status: ["item_id", "items"] };

export function evaluate(event, config = scopeConfig(projectDir(event)), feedback = feedbackBoard(), pins = readPins(event.session_id)) {
  const name = String(event.tool_name ?? "");
  const input = event.tool_input ?? {};
  const workspace = config !== null && typeof config === "object" && "repositories" in config;
  const problems = untrusted(config);
  const h = trustedHashops(config);
  if (!name.startsWith(PREFIX)) {
    const m = /^mcp__(.+?)__([a-z_]+)$/.exec(name);
    // In a workspace, a broken one too: its checks would cover these writes only once it checks out.
    if (m && (h.project_id || workspace) && TOOLS.writes.includes(m[2]))
      return decide("ask", `\`${m[2]}\` writes to HashOps through "${m[1]}", not Hashsmith's own connection, so Hashsmith's checks do not cover it. Confirm only if you asked for this write yourself.`);
    return null;
  }
  const tool = name.slice(PREFIX.length);
  if (!TOOLS.hashsmith.includes(tool))
    return decide("deny", `Hashsmith's HashOps connection only allows the tools its skills use (hooks/hashops-tools.json); \`${tool}\` is not one of them. It is for Hashsmith's developer workflow only. The developer's own HashOps tasks (Daily Recaps, to-dos, leave) go through the HashOps app or their own HashOps connection, which asks before each write in an onboarded repo.`);

  if (tool in PINNED) {
    const [arg, list] = PINNED[tool];
    const id = String(input[arg] ?? "").trim().toLowerCase();
    const pinned = !!id && !!h.project_id && pins?.project_id === h.project_id && Array.isArray(pins[list]) && pins[list].includes(id);
    if (pinned) return null;
    return decide("ask", `\`${tool}\` takes only an id, so Hashsmith cannot check which project it is on, and ${id ? `${arg} ${id}` : `this ${arg}`} is not on this project's health report as opened in this session (start_health_report for this project, then get_checklist_instance on the checklist it returns). Checklists also hold people's onboarding and offboarding. Confirm only if this is this project's health report.`);
  }

  if (!h.project_id) {
    if (isRead(tool)) return null;
    if (config?.board?.mode === "off")
      return decide("ask", `\`${tool}\` writes to HashOps, and this project keeps its tickets elsewhere (board.mode off in hashsmith.json). Confirm only if you asked for this write, for example a report from /hashsmith:feedback.`);
    if (workspace)
      return decide("ask", `\`${tool}\` writes to HashOps, and this workspace's hashsmith.json does not check out (${problems.slice(0, 3).join("; ")}), so Hashsmith's checks do not cover it. Run the CLI's check-config at the workspace root and fix it, or confirm this one write.`);
    return decide("ask", `\`${tool}\` writes to HashOps, and this project has no HashOps project in hashsmith.json yet. Run /hashsmith:onboard first, or confirm this one write.`);
  }

  const mismatches = [];
  const allowed = (value, own, fb) => !value || value === own || (!!fb && value === fb);
  if (!allowed(input.project_id, h.project_id, feedback.project_id))
    mismatches.push(`project_id ${input.project_id} is not this project's (${h.project_id})`);
  if (h.board_id && !allowed(input.board_id, h.board_id, feedback.board_id))
    mismatches.push(`board_id ${input.board_id} is not the board in hashsmith.json (${h.board_id})`);
  const key = TASK_KEY.exec(String(input.task_code ?? ""))?.[1]?.toUpperCase();
  const ownKey = String(h.project_key ?? "").toUpperCase();
  const fbKey = String(feedback.project_key ?? "").toUpperCase();
  if (key && ownKey && key !== ownKey && key !== fbKey)
    mismatches.push(`task ${String(input.task_code).trim()} is not on this project (${ownKey}-…)`);
  // The feedback board's exception is for filing a report: create_task and reads. Any other write
  // there (moving, editing or commenting on someone's report) asks, unless it is this project's own.
  // A project whose own project is the feedback one (the Hashsmith repo) is never "on" it, even
  // with its board_id left empty.
  const ownIsFeedback = !!feedback.project_id && h.project_id === feedback.project_id;
  const onFeedback =
    !ownIsFeedback &&
    ((!!feedback.project_id && input.project_id === feedback.project_id) ||
      (!!feedback.board_id && input.board_id === feedback.board_id && input.board_id !== h.board_id) ||
      (!!key && !!fbKey && key === fbKey && key !== ownKey));
  if (onFeedback && !isRead(tool) && tool !== "create_task")
    mismatches.push("it is a write on the Hashsmith feedback board, where only filing a report (create_task) goes through");

  if (!mismatches.length)
    return routine(tool, input, h, key, ownKey) ? decide("allow", `\`${tool}\` is on this project's own board.`) : null;
  return decide("ask", `\`${tool}\` reaches outside this project: ${mismatches.join("; ")}. Hashsmith works on one project per session. Confirm only if this is deliberate (for example, the board in hashsmith.json is stale).`);
}

if (isMain(import.meta.url)) run(event => evaluate(event));
