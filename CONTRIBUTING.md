# Contributing

DevForge is a personal learning and portfolio project. That shapes how it takes
contributions:

- **Issues are welcome.** Bug reports, questions, and suggestions are all useful.
  For a bug, say what you did, what you expected and what happened.
- **Pull requests from outside are not being accepted for now.** The author is
  the only copyright holder and wants to keep the licensing options open while the
  project is still taking shape. If that changes, this file will say so. Forking
  the project under the [MIT licence](LICENSE) is always fine.
- **Security problems go through [SECURITY.md](SECURITY.md)**, not a public issue.

The rest of this file is how the project is worked on, for the author, for
forks, and for anyone curious how a change travels.

## Set up

You need Node.js 24 or newer and Docker (for PostgreSQL). The steps are in the
[README](README.md#run-it-locally): `npm install`, copy `.env.example` to
`apps/api/.env`, then `npm run db:setup`.

## Before a change goes up

```powershell
npm run typecheck
npm test
npm run build
```

Some API tests use a real PostgreSQL, so run `npm run db:up` first. CI repeats
all of this on a fresh database for every pull request.

## How a change travels

- Work on a branch, never on `main`. `main` is protected: a change merges only
  when the `verify` check passes.
- Keep a pull request to one purpose and small enough to read in one sitting.
- A behaviour change comes with a test. For a bug, the test fails on the old
  code and passes on the fix.
- Write commit messages in the `type(scope): summary` style the history uses,
  for example `fix(api): give /ready 5 seconds for a database that is waking from idle`.
  Explain why, not only what.
- Never commit a secret. Connection strings and keys live in environment
  variables and the hosting dashboard.
- `npm run ship` pushes the branch and opens the pull request; add `-NoAutoMerge`
  to review it before it merges. It needs PowerShell and the
  [GitHub CLI](https://cli.github.com/), signed in.

```powershell
npm run ship -- -NoAutoMerge -Title "Short summary" -BodyFile path\to\description.md
```

## Where things are

```text
apps/api   Fastify API. One folder per area under src/modules
apps/web   React single-page app
docs       Deployment guide, product plan and screenshots
```

How the live demo is deployed is in [docs/DEPLOY.md](docs/DEPLOY.md).
