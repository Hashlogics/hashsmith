## Check until green

1. **The patch.** CLI `save-patch --quick -- <path> …` with every file you changed, each quoted. It
   saves the change outside the repository and prints its `path`, `files` and any `skipped` file.
   Its `risk` can be ignored here. Run it again after every fix.
2. **The project's chain,** then the rest of `reference/verification-report.md`, in its order.
   Every line comes from a command that ran in this session.
