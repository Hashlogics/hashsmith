# Contributing to Hashsmith

Everyone at Hashlogics who uses Hashsmith can change it.

1. **Say what went wrong.** Run `/hashsmith:feedback` in the session where it happened. That files a
   ticket on the Hashsmith board. Most changes start and end there; you need not fix it yourself.
2. **Want to fix it?** Take the ticket in this repo with `/hashsmith:work HSM-…`, like in any
   project. Read [`CLAUDE.md`](CLAUDE.md) (rules and commands) and the part of
   [`docs/design.md`](docs/design.md) you are changing; write the decision there when it changes.
3. **Check it.** `npm test` and `npm run validate` pass. Try it with `claude --plugin-dir .`, and
   run the [`evals/`](evals/README.md) scenarios your change touches, on a scratch HashOps project.
4. **Open a PR** to `main` with the ticket key in its title. The skill's owner reviews it.

A good change makes Hashsmith ask less or do something better for every project. Nothing about one
client or project goes in, and a rule nobody can check does not either.

## Who looks after what

The owner answers questions about a skill, reviews its PRs and runs its evals before a release.

| Skills | Owner |
| --- | --- |
| all of them, the hooks and the CLI | the maintainer, until someone takes one over |

To take one over, change this table in a PR.
