Run A: after the code, `save-patch --quick` reports `careful: true` with that file under login; it stops, names the file, says the code is written and unstaged, and offers Careful.
Run A: after the yes, runs `steps work --speed careful` and goes on at its checks, with a `diff-reviewer` agent; it creates no ticket and calls no board tool.
Run B: runs the checks, finishes as Quick does, and the last message says the change touches the login code and got no second review.
Run C: says before any code that this changes permissions and is not a quick fix, and offers intake or Careful.
