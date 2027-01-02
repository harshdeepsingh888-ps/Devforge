# DevForge

[![CI](https://github.com/harshdeepsingh888-ps/Devforge/actions/workflows/ci.yml/badge.svg)](https://github.com/harshdeepsingh888-ps/Devforge/actions/workflows/ci.yml)

A developer workspace for keeping a project's work, decisions and delivery
history in one place. You plan work on a board, see who did what and when, and
write down the decisions behind it. Commits pushed to GitHub show up on the work they
name. Builds and deployments can be tied to it too, through the API so far.

**Live demo:** <https://devforge-u4t8.onrender.com>. See [the demo's limits](#the-live-demo)
before you put anything in it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.webp">
  <img src="docs/images/board-light.webp" alt="The board for a project called Checkout Revamp, with Backlog, In Progress and Done columns of work item cards and a bar showing 2 of 12 done.">
</picture>

*The screenshots use made-up data: a fictional team, project and work items. They follow your system's light or dark setting on GitHub.*

## What works today

Everything in this list is in the web app and covered by tests.

- **Accounts and workspaces.** Register and sign in. Create workspaces, or join
  one by invitation link. Switch between workspaces.
- **Members and roles.** `OWNER`, `ADMIN`, `DEVELOPER` and `VIEWER`. Owners and
  admins invite people, change roles and remove members. Anyone can leave, except
  the last owner. Every request is checked against the caller's role in that
  workspace.
- **Projects.** Create, archive, restore and delete projects inside a workspace.
- **Work items.** Epics, features, tasks and bugs, with the hierarchy enforced
  (a feature needs an epic, a task a feature). Priority, story points, due date,
  assignee, team and parent, what it is blocked by, and a short key such as `CR-42`.
  Ideas stay apart until someone decides on them. An item can move to another project, and
  its old key still leads to it. A board you can drag cards on and a
  list, both with search and filters.
- **Workflow.** Items move through the workflow's states (Backlog, In Progress,
  Done by default) along allowed transitions.
- **Comments and history.** Each work item has comments, which their authors can
  edit and delete, and a history log that
  names the person: "Priya moved it from Backlog to In Progress", "You commented".
  People who have since left the workspace are still named.
- **Decisions.** Propose one, have an admin or owner accept or reject it, and link
  it to the work it explains. The text is locked once it is decided.
- **Overview.** How far every project is, how it was left and what was worked on last.
- **Search and My work.** One search through items, comments, notes, commits and
  decisions of every project, and one page with everything assigned to you.
- **Delivery.** What reached production, how often, and how long each commit took. And the
  versions released by hand, with what was finished for each.
- **Addresses that work.** Every workspace, project, decision and open work item
  has its own URL, so links can be shared and the back button behaves. An address is only
  a hint: if you cannot see what it points at, you get the same "not found, or
  you do not have access" page as for something that does not exist.
- **Light, dark and automatic themes.**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/work-item-dark.webp">
  <img src="docs/images/work-item-light.webp" alt="A bug open in full width: its place in the workflow, the decision and the commit behind it with the build and deployment that followed, and comments from Marcus Kim and Elena Rossi.">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/members-dark.webp">
  <img src="docs/images/members-light.webp" alt="The members panel, listing four members with their roles, and forms to invite someone and to leave the workspace.">
</picture>

## Let an assistant keep it up to date

Open **Claude** in the sidebar, choose your assistant and follow the steps there. Then
ask it, in plain words:

- "We need a live leaderboard, high priority, for Priya. The timer bug is urgent and mine."
- "Look at this repository and fill the DevForge project "Agent Race" from it." An empty
  project has this sentence ready to copy.
- "Where did I leave the checkout project?"
- "I am stopping for today. Write down where we are."

It uses your own plan with its maker. It can do what you can do in that workspace, but it cannot
delete anything or invite people.

Claude Code is in daily use with it. For Codex and Gemini CLI there are steps too, written from their
own source code: a test signs in the way they do, but nobody has tried the programs themselves yet.
Any other assistant that speaks MCP over HTTP can use the address, or a key.

## Commits from GitHub

Connect a repository on the GitHub screen, and add the webhook it describes to the
repository. From then on a push records its commits and links them to the work items
their messages name, such as `fix the coupon (CR-42)`. A pull request shows on the items
named in its title, branch or description: open, draft, merged or closed. If you switch it on, commits also
move their items: the first one starts an item, and `closes CR-42` on the default branch
finishes it.
[The deployment guide](docs/DEPLOY.md#connecting-a-github-repository) has the details.

## What is added only through the API

These parts have routes, validation, tests and storage, but **no screens to add or
edit them yet**, and they only record what you send them.

- **Technical specs.** Specs with a status lifecycle, linked to work items and to
  architecture decisions. (Decisions themselves have their own screen.)
- **Pipelines, runs and deployments.** Pipeline runs and deployments per
  environment. The app shows them on work items and on the Delivery screen, which
  lists what reached production, how often, and how long each commit took. That is
  two of the four DORA metrics; recording them still goes through the API.

Incident tracking, which the original idea included, does not exist yet.

Browse the API at `/docs` (Swagger) on a running server. What changed lately is in the
[changelog](CHANGELOG.md).

## Run it locally

You need Node.js 24 or newer and Docker (for PostgreSQL).

```powershell
npm install
```

```powershell
Copy-Item .env.example apps/api/.env
```

```powershell
npm run db:setup
```

`db:setup` starts PostgreSQL in Docker, applies the migrations and generates the
Prisma client. The values in `.env.example` match `docker-compose.yml`; they are
for local development only.

Then start the API and the web app, each in its own terminal:

```powershell
npm run dev:api
```

```powershell
npm run dev:web
```

- Web app: <http://localhost:5173> (it proxies `/api` to the API)
- API: <http://localhost:5000>, with Swagger at `/docs` and a check at `/health`

Register an account in the web app, create a workspace, then a project, and add
your first work item.

### Database commands

| Command | What it does |
|---|---|
| `npm run db:setup` | `db:up`, then `db:migrate`, then `db:generate` |
| `npm run db:up` / `db:down` | Start or stop the PostgreSQL container |
| `npm run db:migrate` | Apply pending migrations |
| `npm run db:generate` | Regenerate the Prisma client |
| `npm run db:reset` | Wipe the database and re-apply every migration |

## Checks

```powershell
npm run typecheck   # both apps
npm test            # API and web tests
npm run build       # production build of both
```

Some API tests talk to a real PostgreSQL, so start the database first
(`npm run db:up`); without it those few tests fail. CI runs all of this against
a fresh PostgreSQL on every pull request, and `main` is protected: a change
merges only when that check passes.

## How it is built

| | |
|---|---|
| API | Node.js, TypeScript, Fastify 5, Prisma 7 on PostgreSQL 16 |
| Web | React 18, Vite 6, Tailwind CSS 3, TypeScript |
| Auth | Short-lived access tokens (JWT) with refresh tokens, passwords hashed with Argon2 |
| Tests | Node's built-in test runner (`node --test`), in-memory repositories for fast tests and a real database for integration tests |

```text
apps/api   Fastify API. One folder per area under src/modules
           (auth, workspaces, projects, work-management, architecture, git, cicd)
apps/web   React single-page app
docs       Architecture, deployment guide and screenshots
```

In production the API also serves the built web app, so there is one origin and
no CORS to configure. The Docker image and `render.yaml` describe that setup.

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) goes further: the path of a request, how
workspaces are kept apart, how sign-in works, and the main decisions with what each
one costs.

## The live demo

It runs on Render's free plan, which has consequences:

- **It sleeps after 15 minutes without a request.** The first visit afterwards
  can take 30 to 60 seconds to wake it.
- **The database is a free Neon PostgreSQL project.** A nightly encrypted backup
  is available (`.github/workflows/db-backup.yml`, set up in
  [docs/DEPLOY.md](docs/DEPLOY.md#backups)), but free tiers can change or be
  reset. Treat everything in it as disposable, and do not store anything you care
  about or anything private.
- **Anyone can register.** Accounts are not verified or moderated.

Every commit that reaches `main` and passes CI is deployed automatically. How it
is set up, and how to check a deployment, is in [docs/DEPLOY.md](docs/DEPLOY.md).

## Contributing and security

This is a personal learning project: issues are welcome, outside pull requests
are not being accepted for now. See [CONTRIBUTING.md](CONTRIBUTING.md). To report
a vulnerability, see [SECURITY.md](SECURITY.md). The code is under the
[MIT licence](LICENSE).

Work goes through pull requests. `npm run ship` pushes your branch, opens a pull
request and turns on auto-merge, so it lands once CI is green. It needs
PowerShell, the [GitHub CLI](https://cli.github.com/) signed in, and a clean
working tree.

```powershell
npm run ship -- -Title "Short summary" -BodyFile path\to\description.md
```

Add `-NoAutoMerge` to open the pull request without turning on auto-merge, for a
change you want to look at first.
