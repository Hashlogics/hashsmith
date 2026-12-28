// The CLI's secret-scan: where a repository's files hold something shaped like a live secret. It
// reports the file, the line and the kind, and never the value: the result goes into a session and a
// report. Env files are named, never opened. Old commits are not searched here, only the names of env
// files that were ever committed: their contents are a job for gitleaks.
import { isEnvFile } from "../hooks/env-guard.mjs";

export const MAX_HITS = 200;
export const MAX_BYTES = 1_000_000;

const LOCKFILE = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|poetry\.lock|uv\.lock|Pipfile\.lock|composer\.lock|Gemfile\.lock|Cargo\.lock|go\.sum)$/;
const TEST_PATH = /(^|\/)(tests?|__tests__|__mocks__|spec|fixtures|e2e|cypress)\/|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$/i;
const PLACEHOLDER = /[<>{}$*[\]]|example|placeholder|changeme|your[-_]|x{4,}/i;

/** What a JWT opens, when it is worth reporting: Supabase's service key skips every row rule. The
 *  anon key is public by design, and the local stack's demo keys are the same on every machine. */
function jwtKind(token) {
  try {
    const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    return claims.role === "service_role" && claims.iss !== "supabase-demo" ? "Supabase service-role key" : null;
  } catch {
    return null;
  }
}

/** A database URL with a password, on a host that is not this machine or a compose service. */
function dbUrlKind(_url, password, host) {
  return host.includes(".") && host !== "127.0.0.1" && !PLACEHOLDER.test(password) ? "database URL with a password" : null;
}

function entropy(s) {
  const counts = {};
  for (const ch of s) counts[ch] = (counts[ch] ?? 0) + 1;
  return -Object.values(counts).reduce((sum, n) => sum + (n / s.length) * Math.log2(n / s.length), 0);
}

const looksRandom = value => /\d/.test(value) && /[a-z]/i.test(value) && entropy(value) >= 3.5;

// [pattern, kind], or a function of the match and its groups that returns the kind or null.
const PATTERNS = [
  [/-----BEGIN (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----/g, "private key"],
  [/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, "AWS access key"],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}|\bgithub_pat_\w{50,}/g, "GitHub token"],
  [/\bglpat-[\w-]{20,}/g, "GitLab token"],
  [/\b[sr]k_live_[A-Za-z0-9]{16,}/g, "Stripe live key"],
  [/\bwhsec_[A-Za-z0-9+/]{24,}/g, "webhook signing secret"],
  [/\bxox[abeprs]-[\w-]{10,}/g, "Slack token"],
  [/hooks\.slack\.com\/services\/T\w+\/B\w+\/\w+/g, "Slack webhook URL"],
  [/\bAIza[\w-]{35}/g, "Google API key (public in Firebase web apps: check its restrictions)"],
  [/(?<![\w-])sk-ant-[\w-]{20,}/g, "Anthropic API key"],
  [/(?<![\w-])sk-(?!ant-)[\w-]{20,}/g, m => (looksRandom(m) ? "API key (sk-…)" : null)],
  [/\bsb_secret_[\w-]{20,}/g, "Supabase secret key"],
  [/\bsbp_[0-9a-f]{40}\b/g, "Supabase access token"],
  [/\bSG\.[\w-]{16,}\.[\w-]{16,}/g, "SendGrid key"],
  [/\bnpm_[A-Za-z0-9]{36}\b/g, "npm token"],
  [/\beyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/g, jwtKind],
  [/\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?):\/\/[^\s:@/'"]*:([^\s@/'"]+)@([^\s:/?'"]+)/g, dbUrlKind],
  [
    /(?:secret|passw(?:or)?d|api[_-]?key|access[_-]?key|auth[_-]?token|private[_-]?key)\w*["']?\s*[:=]\s*["'`]([\w+/=.-]{16,})["'`]/gi,
    (_m, value) => (looksRandom(value) ? "hard-coded value named like a secret" : null),
  ],
];

/** The secret-shaped places in one file's text: [{line, kind}], never the value. A line caught by a
 *  known pattern is not repeated for its name alone. */
export function secretsIn(text) {
  const hits = [];
  text.split("\n").forEach((line, i) => {
    const kinds = new Set();
    for (const [pattern, kind] of PATTERNS) {
      for (const m of line.matchAll(pattern)) {
        if (/EXAMPLE|x{6,}/i.test(m[0])) continue;
        const found = typeof kind === "string" ? kind : kind(...m);
        if (found && !(kinds.size && found.startsWith("hard-coded"))) kinds.add(found);
      }
    }
    for (const kind of kinds) hits.push({ line: i + 1, kind });
  });
  return hits;
}

/** The scan. `tracked` and `untracked` are the paths git lists (ignored files are in neither);
 *  `read(path)` gives a regular file's text, or null when it cannot be scanned (too large, binary, a
 *  symlink). `committed`: every path ever added, or null when the history cannot be read. */
export function secretScan({ tracked, untracked, committed, read }) {
  const envFiles = [
    ...tracked.filter(isEnvFile).map(path => ({ path, state: "tracked" })),
    ...untracked.filter(isEnvFile).map(path => ({ path, state: "not ignored" })),
  ];
  const hits = [];
  let scanned = 0;
  let notScanned = 0;
  for (const path of [...tracked, ...untracked]) {
    if (isEnvFile(path) || LOCKFILE.test(path)) continue;
    const text = read(path);
    if (text === null) {
      notScanned++;
      continue;
    }
    scanned++;
    for (const hit of secretsIn(text)) hits.push({ path, ...hit, ...(TEST_PATH.test(path) ? { test: true } : {}) });
  }
  hits.sort((a, b) => Number(a.test ?? false) - Number(b.test ?? false)); // real code first
  return {
    scanned,
    not_scanned: notScanned,
    hits: hits.slice(0, MAX_HITS),
    ...(hits.length > MAX_HITS ? { more: hits.length - MAX_HITS } : {}),
    env_files: envFiles,
    env_files_in_history: committed === null ? null : [...new Set(committed.filter(isEnvFile))].sort(),
  };
}
