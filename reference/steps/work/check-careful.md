3. **A second reviewer.** Start a `diff-reviewer` agent given only the patch file and the
   acceptance criteria, never your reasoning.
4. Fix every failure and every critical or important finding, then run the project's chain again.
   Start the `diff-reviewer` again **only when its last round had a critical or important
   finding**. Three rounds at most; after the third, stop with what is still failing.
