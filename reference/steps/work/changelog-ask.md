**Changelog.** Not settled for this project yet: run CLI `changelog` and follow
`reference/changelog.md` ("Modes"): record what it finds in `hashsmith.json`, or ask its one
question. Say that `hashsmith.json` changed too. In `write` mode, a `feat`, `fix` or `perf` users
would notice then adds one plain-English line under `## Unreleased`, and CLI
`changelog-check <type> < "$P"` checks it on the saved patch (`P` is the `path` that `save-patch`
prints).
