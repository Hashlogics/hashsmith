#!/usr/bin/env node
// PreToolUse(Bash): Hashsmith's only git writes are creating or switching to an ai/* branch, and
// committing files named one by one. Both ask first, every time. Everything else that changes git
// state is denied (design §9). The check is an allowlist, so a git write nobody thought of is denied
// too. Outside Hashsmith projects it has no opinion: the project's own permissions decide.
import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { commands, decide, inProject, isMain, projectDir, readConfig, repoRoot, run } from "./lib.mjs";

// Options that come before the subcommand; the ones in TAKES_VALUE consume the next token.
const TAKES_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--super-prefix", "--config-env"]);

// Read-only subcommands, allowed as-is.
const READ = new Set([
  "status", "diff", "log", "show", "blame", "fetch", "rev-parse", "ls-files", "ls-tree", "ls-remote",
  "describe", "shortlog", "grep", "cat-file", "show-ref", "for-each-ref", "merge-base", "rev-list",
  "reflog", "whatchanged", "name-rev", "check-ignore", "check-attr", "count-objects", "var", "version", "help",
  "difftool", "range-diff", "cherry",
]);
// Read-only only in some forms: returns true when these args are a read.
// branch / tag list when they have no write flag and no name, or when --list makes names patterns.
const listing = (writeFlags, valueFlags) => args => {
  if (args.some(a => writeFlags.test(a))) return false;
  if (args.includes("-l") || args.includes("--list")) return true;
  return !args.some((a, i) => !a.startsWith("-") && !valueFlags.has(args[i - 1]));
};
const READ_IF = {
  branch: listing(
    /^(-d|-D|-m|-M|-c|-C|-f|-u|--delete|--move|--copy|--force|--set-upstream-to(=.*)?|--unset-upstream|--edit-description|--track|--no-track)$/,
    new Set(["--contains", "--no-contains", "--merged", "--no-merged", "--points-at", "--sort", "--format"]),
  ),
  tag: listing(/^(-d|-a|-s|-u|-f|-m|-F|--delete|--annotate|--sign|--force|--message.*|--file.*)$/, new Set(["--contains", "--no-contains", "--points-at", "--sort", "--format"])),
  remote: args => args.length === 0 || ["-v", "--verbose", "get-url", "show"].includes(args[0]),
  config: args => args.some(a => /^(--get|--get-all|--get-regexp|--list|-l|--show-origin|--show-scope)$/.test(a)) && !args.some(a => /^(--unset|--unset-all|--add|--replace-all|--rename-section|--remove-section|-e|--edit)$/.test(a)),
  worktree: args => args[0] === "list",
  stash: args => args[0] === "list" || args[0] === "show",
  notes: args => args[0] === "list" || args[0] === "show",
};

/** The subcommand and its arguments, skipping git's global options; null when there is none. */
function parseGit(tokens) {
  let i = 1;
  while (i < tokens.length && tokens[i].startsWith("-")) {
    const t = tokens[i];
    i += TAKES_VALUE.has(t) ? 2 : 1;
  }
  return i < tokens.length ? { sub: tokens[i], args: tokens.slice(i + 1), globals: tokens.slice(1, i) } : null;
}

/** The files a commit (or the `add -N` before it) names, or why it is refused: only options that
 *  neither widen it nor skip a check, then `--` and every file by its own name. */
function namedFiles(sub, args, globals) {
  if (globals.some((g, i) => g !== "-C" && globals[i - 1] !== "-C")) return { deny: "it may take no git option but -C, so no hook or setting is bypassed" };
  const cut = args.indexOf("--");
  const files = cut === -1 ? [] : args.slice(cut + 1);
  if (!files.length) return { deny: "it must name its files after `--`, so nothing else goes in" };
  const flags = args.slice(0, cut);
  for (let i = 0; i < flags.length; i++) {
    if (sub === "add" ? /^(-N|--intent-to-add)$/.test(flags[i]) : /^(-m|--message|-F|--file)$/.test(flags[i]) && ++i < flags.length) continue;
    return { deny: `\`${flags[i] ?? sub}\` is not allowed (no -a, --all, --amend or --no-verify)` };
  }
  if (sub === "add" && !flags.length) return { deny: "it may only list new files (-N), never stage content" };
  const wide = files.find(f => /[*?]/.test(f) || f.startsWith(":") || /(^|\/)\.{0,2}$/.test(f));
  return wide === undefined ? { files } : { deny: `"${wide}" is not one file` };
}

const AI_BRANCH = /^ai\/[A-Za-z0-9][A-Za-z0-9._/-]*$/;

/** "allow" (read), "ask" (an ai/* branch), or a deny reason. */
export function judge(tokens) {
  const parsed = parseGit(tokens);
  if (!parsed) return "allow";
  const { sub, args, globals } = parsed;
  if (READ.has(sub)) return "allow";
  if (READ_IF[sub]?.(args)) return "allow";

  if (sub === "switch") {
    const create = args.findIndex(a => a === "-c" || a === "--create");
    const names = args.filter((a, i) => !a.startsWith("-") && (create < 0 || i > create));
    const target = create >= 0 ? args[create + 1] : names[0];
    if (target && AI_BRANCH.test(target) && !args.some(a => /^(-C|--force-create|-f|--force|--discard-changes|--merge|-m)$/.test(a)))
      return "ask";
    return `\`git switch\` is allowed only to create or switch to an ai/* branch (got "${args.join(" ")}").`;
  }
  if (sub === "add" || sub === "commit") {
    const { deny } = namedFiles(sub, args, globals);
    return deny ? `\`git ${sub}\`: ${deny}. Use the command that the Hashsmith CLI's commit-command prints.` : "ask";
  }
  return `\`git ${sub}\` changes git state, and Hashsmith never does that. Leave it to the developer and tell them what to run, if anything.`;
}

export function evaluate(event) {
  if (event.tool_name !== "Bash") return null;
  let ask = null;
  let cwd = event.cwd || projectDir(event);
  const at = p => resolve(cwd, String(p).replace(/^~(?=\/|$)/, homedir()));
  for (const tokens of commands(event.tool_input?.command)) {
    if (tokens[0] === "cd") cwd = at(tokens.slice(1).find(t => !t.startsWith("-")) ?? "~");
    if (!/(^|\/)git$/.test(tokens[0])) continue;
    const verdict = judge(tokens);
    if (verdict === "allow") continue;
    if (verdict !== "ask") return decide("deny", verdict);
    const { sub, args, globals } = parseGit(tokens);
    if (sub === "switch") {
      ask ??= `create or switch to the branch with \`${tokens.join(" ")}\`. The working tree should be clean first (design §4).`;
      continue;
    }
    const dir = globals.reduce((d, g, i) => (globals[i - 1] === "-C" ? resolve(d, g) : d), cwd);
    // Any value but "ask" (or none) is a no, a misspelled one included.
    if (![undefined, "", "ask"].includes(readConfig(repoRoot(dir) ?? dir)?.repo?.commits))
      return decide("deny", "this project keeps commits to the developer (`repo.commits` in hashsmith.json). Show the commit message and stop.");
    const { files } = namedFiles(sub, args, globals);
    const folder = files.find(f => isFolder(join(dir, f)));
    if (folder) return decide("deny", `\`git ${sub}\`: "${folder}" is a folder. Name each file, so nothing else goes in.`);
    if (sub === "commit") ask = `commit ${files.length === 1 ? "this file" : `these ${files.length} files`}${subject(args, dir)}. Nothing is pushed.`;
    else ask ??= "list new files for a commit.";
  }
  return ask ? decide("ask", ask) : null;
}

const isFolder = path => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false; // a deleted file is committed by its name
  }
};

/** The commit's subject line for the prompt, from -m or the -F file. */
function subject(args, dir) {
  const after = (...flags) => args[args.findIndex(a => flags.includes(a)) + 1];
  try {
    const text = args.some(a => a === "-F" || a === "--file") ? readFileSync(resolve(dir, after("-F", "--file")), "utf8") : after("-m", "--message");
    return ` as "${text.trim().split("\n")[0].slice(0, 100)}"`;
  } catch {
    return "";
  }
}

if (isMain(import.meta.url)) run(inProject(evaluate));
