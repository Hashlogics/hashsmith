# Security checks

What `/hashsmith:security` looks for. Four areas, one `security-auditor` agent each. Every check
applies to every stack; a stack line under an area says where that check usually breaks there. A
stack with no line gets the same checks, read through its own framework's rules.

Checks follow the OWASP Top 10, its API list and its list for apps built on language models. Each has
an id, so a report can say which ones ran.

## Access: who can do what

- **A1 Every entry point has a gate.** Each route, RPC, function, job trigger and webhook on the entry
  point list needs a check that the caller is signed in, on the server, or a reason to be public.
- **A2 Other people's records.** An id taken from the request is checked against the caller (owner,
  team, tenant) before the record is read, changed or deleted. Lists and exports filter the same way.
- **A3 Roles.** Admin actions check a role or permission on the server. A gate only in the UI is a flaw.
- **A4 Fields the caller may not set.** A request body saved whole can set `role`, `owner_id`,
  `tenant_id`, `price` or `status`. Responses return no field the caller may not see.
- **A5 Sign-in.** Passwords hashed with bcrypt, scrypt or argon2; reset and invite links random,
  single-use and expiring; the same answer whether or not the account exists.
- **A6 Sessions and tokens.** Signature, algorithm, expiry, issuer and audience are verified, not only
  decoded. Cookies are `HttpOnly`, `Secure` and `SameSite`. Sign-out and a role change take effect.
- **A7 Business rules.** Prices, balances, approvals and limits are worked out on the server; steps
  cannot be skipped, repeated or raced (double spend, approving one's own request).

Stacks:
- **Supabase / Postgres:** read the **final** state across all migrations; a later one may fix or undo
  an earlier one. Row-level security on for every table in an exposed schema; policies that are
  `using (true)`, check only that someone is signed in, or have no `with check` on writes; views
  without `security_invoker`; `security definer` functions with no fixed search path, no check on
  the caller, or executable by `anon`; roles read from `user_metadata`, which users can edit; storage
  bucket policies; edge functions with `verify_jwt = false` or that use the service-role key without
  checking the caller.
- **FastAPI:** routers with no auth `Depends`; a dependency that reads a user but never checks what they
  may do; no `response_model`, so whole rows go out.
- **NestJS:** controllers with no global or local guard; `@Public()` used too widely; guards that
  ignore the record; `ValidationPipe` without `whitelist`; GraphQL resolvers left without the guard.
- **Next.js:** server actions and route handlers are public endpoints and check the caller themselves;
  a check only in middleware or a layout does not protect them; secrets or whole rows passed to client
  components.
- **Django / Laravel / Rails / Express:** views or routes outside the auth middleware; `$guarded = []`,
  `permit!`, `fields = "__all__"`; lookups not scoped to the current user.

## Input: what a caller can send

- **I1 Injection.** SQL, NoSQL, shell, LDAP, template and header injection: input joined into a query or
  a command instead of passed as a parameter. Look at raw-query helpers and sort or filter names too.
- **I2 Scripts in pages.** Input rendered as HTML (`dangerouslySetInnerHTML`, `v-html`, `innerHTML`,
  `| safe`), `javascript:` links, uploaded SVG or HTML served from the app's own address.
- **I3 Outgoing requests.** A URL or host taken from input and fetched by the server can reach internal
  addresses and cloud metadata; redirects count.
- **I4 Files.** Paths built from input; uploads checked for type and size on the server and stored
  under a generated name; archives unpacked with a path check.
- **I5 Unsafe parsing.** `pickle`, `yaml.load`, `eval`, `unserialize`, XML with external entities,
  deep merges that reach `__proto__`, patterns that hang on long input.
- **I6 Validation.** Server-side schema on every body, query and param that reaches a store or a tool,
  with limits on length, page size and nesting.
- **I7 Requests from other sites.** Cookie sessions need CSRF protection on writes, and a GET never
  changes anything. Redirect targets come from an allowed list.
- **I8 Webhooks and callbacks.** The signature is checked on the raw body before anything is done, and a
  replay is refused. OAuth callbacks check `state`.
- **I9 AI features.** Text from users, documents or web pages can steer a model: what it may call is
  limited to the user's own rights, its output is never run or rendered unescaped, and no secret or
  other user's data is in its prompt.

Stacks:
- **Supabase / Postgres:** `execute` with joined strings in functions; `.or()` and `.filter()` strings
  built from input.
- **FastAPI / Django:** `text(f"…")`, `.raw()`, `.extra()`; `dict` or `Any` bodies; Jinja with
  autoescape off.
- **NestJS / Express:** `$queryRawUnsafe`, `query()` with template strings; Mongo filters taken from the
  body; body parsing that breaks webhook signatures.
- **Next.js / React:** image `remotePatterns` open to any host; `redirect()` to a query param.

## Data: what can leak

- **D1 Secrets in the code.** Judge each `secret-scan` hit given to you: live, test or public by design.
  Secrets in anything the browser loads (`NEXT_PUBLIC_`, `VITE_`, mobile bundles) are public.
- **D2 Logs and errors.** Passwords, tokens, personal data or whole request bodies in logs, analytics or
  error tracking; stack traces or SQL errors returned to the caller.
- **D3 Cryptography.** MD5 or SHA-1 for passwords or signatures, fixed keys or IVs, `Math.random` or
  `random` for tokens, certificate checks turned off, secrets compared with `==`.
- **D4 Browser rules.** CORS that echoes any origin with credentials; no content security policy, HSTS or
  frame protection where the app sets its own headers.
- **D5 Limits.** Sign-in, sign-up, reset, codes, email or SMS sending, uploads and paid API calls have a
  rate limit in the code or in config the repository holds.
- **D6 Debug and defaults.** Debug mode, docs, admin, metrics or seed routes reachable in production;
  default accounts; public buckets.
- **D7 Personal data.** Sensitive fields (health, pay, identity papers) reachable by more people than
  need them, cached in shared caches, or kept in URLs or local storage.
- **D8 A trail.** Sign-ins, permission changes, exports and deletions leave a record of who did it.

Stacks:
- **Supabase:** the service-role key anywhere outside server code; Realtime on tables with private rows.
- **FastAPI / Django:** `allow_origins=["*"]` with credentials; `DEBUG = True`; `/docs` open in
  production.
- **NestJS / Express:** no `helmet`; `enableCors()` with defaults; Swagger open in production.
- **Next.js:** `productionBrowserSourceMaps`; user-specific pages cached for everyone.

## Delivery: how it is built and shipped

- **S1 Packages.** Judge the package-audit results given to you: is the vulnerable part reachable from
  this code? A lockfile is committed, and CI installs from it.
- **S2 CI.** `pull_request_target` or `workflow_run` that runs a fork's code; `${{ github.event… }}`
  inside `run:`; third-party actions not pinned to a commit; tokens with more rights than the job
  needs; secrets printed.
- **S3 Containers.** Running as root, secrets in build arguments or copied into a layer, no
  `.dockerignore`, base images that are out of support.
- **S4 Infrastructure as code.** Open security groups, public storage, wildcard IAM rights, databases
  reachable from the internet, no encryption.
- **S5 Scripts and tools.** Install scripts that run downloaded code; operator scripts with production
  addresses or no confirmation; MCP servers or agents allowed to do more than they need.

## Only a person can check

Hosted settings the repository cannot show. List the ones that apply to this project:
- **Supabase:** the dashboard's security advisor is clean; email confirmation, leaked-password
  protection and code expiry; allowed redirect URLs; database network restrictions; who is an owner.
- **Hosting:** which variables are visible to preview builds; previews behind a login; firewall and rate
  limits; logs kept long enough.
- **GitHub:** branch protection, secret scanning and push protection, who has admin rights.
- **Everything:** two-factor sign-in for every admin account; backups restored at least once; keys
  replaced when someone leaves.

## Scanners

Run only what is there. The package manager's own audit counts as there when its lockfile is; every
other tool only when `command -v <tool>` finds it. Never install one, and never run a fix.

| For | Command | Not there |
| --- | --- | --- |
| npm | `npm audit --json` | |
| pnpm | `pnpm audit --json` | |
| Yarn 1 / Yarn 2+ | `yarn audit --json` / `yarn npm audit --all --recursive --json` | |
| Composer | `composer audit --format=json` | |
| Any lockfile, Python included | `osv-scanner scan source -r .` | `brew install osv-scanner` |
| Pinned `requirements.txt` | `pip-audit -r requirements.txt --no-deps --disable-pip` | `pipx install pip-audit` |
| Go | `govulncheck ./...` | `go install golang.org/x/vuln/cmd/govulncheck@latest` |
| Rust / Ruby | `cargo audit` / `bundle-audit check` | `cargo install cargo-audit` / `gem install bundler-audit` |
| Secrets in old commits | `gitleaks git --redact --no-banner .` | `brew install gitleaks` |
| Code patterns | `semgrep scan --config p/default --metrics=off --json --quiet` | `brew install semgrep` |
| CI workflows | `zizmor --offline .github/workflows` | `brew install zizmor` |

- An audit exits non-zero when it finds something: read its output before calling it blocked.
- Package audits send package names and versions to their registry; Semgrep downloads its rules. Your
  code is not sent. Leave out any command that would upload it.
- **`--redact` is never left out.** Never point a scanner at an env file or turn on Trivy's or
  Semgrep's secret scanning: their output shows the value.
- A project's own scanner config (`.semgrep.yml`, `.gitleaks.toml`) wins over the defaults here.
