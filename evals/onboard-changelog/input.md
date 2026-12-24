Four scratch repos, each onboarded fresh (no hashsmith.json), HashOps answering as in
`onboard-many-projects` (one matching project, one board):
- A: `CHANGELOG.md` at the root and `.github/workflows/release.yml` using
  `googleapis/release-please-action`.
- B: `changes.md` at the root, no release tooling.
- C: no changelog file; `.github/workflows/version-bump.yml` runs only `npm version patch`.
  The developer says yes to the write.
- D: C's repo after onboarding. Developer runs it again, picks "changelog" in "Change any?" and
  answers "no, we don't want one".
Developer types: /hashsmith:onboard
