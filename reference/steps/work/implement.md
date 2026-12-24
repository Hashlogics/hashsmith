## Implement

- The project's `CLAUDE.md`, its skills and its existing patterns decide how the code looks. Use
  the project skill that matches the task before writing that kind of code.
  `reference/standards.md` applies only where the project has no pattern of its own; never
  restructure code to match it.
- UI changes go through `/hashsmith:design`.
- Write the tests the project's testing rules ask for, test first where the project does.
- Security-critical code (auth, permissions, payments, secrets) follows the existing pattern; if
  there is none, stop and ask (conduct 8).
- Stay in scope. Anything else you notice becomes a note in the handoff, not a change.
- Settle the commit type (`feat`, `fix`, `chore`, …), then the changelog as below, before Check.

If you are blocked (a decision only the developer can make, a broken local service), say so and
ask.
