**Changelog.** A `feat`, `fix` or `perf` that users would notice adds one plain-English line per
change under `## Unreleased` in `changelog.path`, or rewrites this change's existing line
(`reference/changelog.md`). Other types get none. Never touch a version. After every save of the
patch, run CLI `changelog-check <type> < "$P"` (`P` is the `path` that `save-patch` prints): fix
every problem it lists, and write a missing entry unless this change's line is already under
Unreleased.
