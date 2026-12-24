## Check until green

1. **The patch.** CLI `save-patch <KEY>…`, with `--exclude <path>` for each file noted in Branch as
   the developer's own (one this ticket changed too stays in, and the handoff says so). It saves
   the change outside the repository, new files included, without touching the index, and prints
   its `path`, `files` and any `skipped` file. Run it again after every fix.
2. **The project's chain,** then the rest of `reference/verification-report.md`, in its order.
   Every line comes from a command that ran in this session.
