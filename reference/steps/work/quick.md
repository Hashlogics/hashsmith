## Quick: a small fix, no ticket

1. Say in one or two lines what you understood and what you will change, then start. Ask first
   only when the request can be read more than one way, or when it is clearly not small or touches
   login, permissions, payments, secrets or a database migration: then say why and offer Careful.
2. Run CLI `tree` and note `files`: what was already changed is the developer's. Work on the
   checked-out branch, whatever it is, dirty or not. No branch switch, no board, no ticket.
3. Read the project's `CLAUDE.md` rules and the code around the change, and follow both. Make the
   smallest change that does it, with a test where the project's rules ask for one. A UI change
   follows the project's design; no taste kit and no screenshots.
4. Settle the commit type (`feat`, `fix`, `chore`, …), then the changelog as below.
