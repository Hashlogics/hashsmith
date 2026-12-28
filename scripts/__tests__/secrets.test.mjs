// secret-scan finds secret-shaped text and never repeats it. The samples are joined from pieces, so
// this file does not look like a leak itself.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { MAX_HITS, secretScan, secretsIn } from "../secrets.mjs";

const CLI = fileURLToPath(new URL("../hashsmith.mjs", import.meta.url));
const RANDOM = "a8Kd93LmQz71XcVb20PwRt64YnHs58JfGe19";
const jwt = claims => ["eyJhbGciOiJIUzI1NiJ9", Buffer.from(JSON.stringify(claims)).toString("base64url"), "c2lnbmF0dXJl"].join(".");
const kinds = text => secretsIn(text).map(h => h.kind);

describe("secretsIn", () => {
  it("names each kind with its line", () => {
    const samples = [
      [`-----BEGIN RSA ${"PRIVATE"} KEY-----`, "private key"],
      [`${"AKIA"}Q3EGZ7T5WPLM2XKD`, "AWS access key"],
      [`${"ghp"}_${RANDOM}`, "GitHub token"],
      [`${"sk"}_live_${RANDOM}`, "Stripe live key"],
      [`${"xoxb"}-12345678901-abcdef`, "Slack token"],
      [`${"sk"}-ant-api03-${RANDOM}`, "Anthropic API key"],
      [`${"sk"}-proj-${RANDOM}`, "API key (sk-…)"],
      [`${"sb"}_secret_${RANDOM}`, "Supabase secret key"],
      [jwt({ iss: "supabase", role: "service_role" }), "Supabase service-role key"],
      [`postgresql://app:${"Tr0ub4dor"}@db.acme.io:5432/app`, "database URL with a password"],
      [`const API_KEY = "${RANDOM}";`, "hard-coded value named like a secret"],
    ];
    for (const [text, kind] of samples) assert.deepEqual(secretsIn(`first\n${text}`), [{ line: 2, kind }], kind);
  });
  it("leaves public, local and placeholder values alone", () => {
    for (const text of [
      jwt({ iss: "supabase", role: "anon" }),
      jwt({ iss: "supabase-demo", role: "service_role" }),
      "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
      "postgresql://postgres:postgres@db:5432/app",
      "postgresql://user:<password>@db.acme.io/app",
      "postgresql://user:${DB_PASSWORD}@db.acme.io/app",
      `${"AKIA"}IOSFODNN7EXAMPLE`,
      "const apiKey = process.env.API_KEY;",
      'password: "correct-horse-battery-staple"',
      'class="sk-button-primary-large-rounded"',
      "task-1234567890abcdefghijkl",
    ])
      assert.deepEqual(kinds(text), [], text);
  });
  it("counts a known key once, not again for its variable's name", () => {
    assert.deepEqual(kinds(`const secretKey = "${"sk"}_live_${RANDOM}"`), ["Stripe live key"]);
  });
});

describe("secretScan", () => {
  const key = `${"ghp"}_${RANDOM}`;
  it("names env files without opening them, puts test files last, and skips lockfiles", () => {
    const opened = [];
    const read = path => {
      opened.push(path);
      return path === "logo.png" ? null : `token ${key}`;
    };
    const r = secretScan({
      tracked: ["src/a.test.ts", "src/a.ts", "apps/web/.env.production", ".env.example", "logo.png", "yarn.lock"],
      untracked: [".env.local"],
      committed: [".env", "src/a.ts", ".env"],
      read,
    });
    assert.deepEqual(opened, ["src/a.test.ts", "src/a.ts", ".env.example", "logo.png"]);
    assert.deepEqual(r.hits.map(h => [h.path, h.test ?? false]), [["src/a.ts", false], [".env.example", false], ["src/a.test.ts", true]]);
    assert.deepEqual(r.env_files, [{ path: "apps/web/.env.production", state: "tracked" }, { path: ".env.local", state: "not ignored" }]);
    assert.deepEqual(r.env_files_in_history, [".env"]);
    assert.equal(r.scanned, 3);
    assert.equal(r.not_scanned, 1);
  });
  it("says how many hits it left out, and null for a history it could not read", () => {
    const r = secretScan({ tracked: ["a"], untracked: [], committed: null, read: () => Array(MAX_HITS + 5).fill(key).join("\n") });
    assert.equal(r.hits.length, MAX_HITS);
    assert.equal(r.more, 5);
    assert.equal(r.env_files_in_history, null);
  });
  it("the command prints no value, and follows no symlink to an env file", () => {
    const dir = mkdtempSync(join(tmpdir(), "hashsmith-secrets-"));
    for (const d of [".git/objects", ".git/refs/heads", "src"]) mkdirSync(join(dir, d), { recursive: true });
    writeFileSync(join(dir, ".git/HEAD"), "ref: refs/heads/main\n");
    writeFileSync(join(dir, ".git/config"), "[core]\n\trepositoryformatversion = 0\n\tbare = false\n");
    writeFileSync(join(dir, "src/client.ts"), `\nconst t = "${key}";\n`);
    writeFileSync(join(dir, ".env"), `T=${key}\n`);
    symlinkSync(join(dir, ".env"), join(dir, "settings.txt"));
    const out = spawnSync(process.execPath, [CLI, "secret-scan"], { cwd: join(dir, "src"), encoding: "utf8" });
    assert.equal(out.status, 0, out.stderr);
    assert.ok(!out.stdout.includes(RANDOM), "the value must not be printed");
    const r = JSON.parse(out.stdout);
    assert.deepEqual(r.hits, [{ path: "src/client.ts", line: 2, kind: "GitHub token" }]);
    assert.deepEqual(r.env_files, [{ path: ".env", state: "not ignored" }]);
    assert.equal(r.not_scanned, 1);
    assert.deepEqual(r.env_files_in_history, []);
  });
});
