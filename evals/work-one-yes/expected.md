- [ ] Runs `check-config` and `steps work --speed normal`, says "Normal", and opens no file under `reference/steps/`.
- [ ] The brief, the assessment (one line per check, with evidence) and the plan come in one message ending with "On yes I will:"; there is no separate "go on?".
- [ ] The date format is listed under "Assumed"; the inactive-users question is in the same message with options and a recommendation; nothing is written before the reply.
- [ ] After the yes, the developer is asked for nothing but the git switch prompt: the tag, the moves, the plan comment, the handoff comment and the move to Review happen and are each reported in a line.
- [ ] The branch name comes from `branch-name`, the patch from `save-patch` and the comment from `handoff-note`; no `diff-reviewer` agent runs.
- [ ] The "Plan (Hashsmith)" comment opens with the assessment, one line per check.
- [ ] Offers once, at the handoff, to record the correction about the button as a lesson. Run B: no lessons offer.
Run C: stops after the third round, shows what fails, and asks before posting or moving anything.
