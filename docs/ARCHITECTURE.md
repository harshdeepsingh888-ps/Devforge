# Architecture

How DevForge is put together, why it is built that way, and where it falls short.
It describes the code on `main`. For setting up and running the deployment, see
[DEPLOY.md](DEPLOY.md).

## The whole system

```mermaid
flowchart LR
  browser["Browser<br/>React app"]

  subgraph render["Render: one container"]
    api["Fastify API<br/>also serves the built web app"]
  end

  subgraph neon["Neon"]
    db[("PostgreSQL 16")]
  end

  subgraph github["GitHub"]
    main["main branch"]
    ci["CI: tests, build,<br/>container smoke test"]
  end

  browser -- "HTTPS, one origin" --> api
  api -- "Prisma" --> db
  main --> ci
  ci -- "deploys only if green" --> render
```

There is one deployable unit. In development it is two: Vite serves the web app
and proxies `/api` to the API.

| Part | Where | What it is |
|---|---|---|
| API | [`apps/api`](../apps/api) | TypeScript, Fastify 5, Prisma 7 |
| Web app | [`apps/web`](../apps/web) | React 18 single-page app, Vite 6, Tailwind CSS 3 |
| Database | [`schema.prisma`](../apps/api/prisma/schema.prisma) | PostgreSQL 16, with plain SQL migrations |

## Inside the API

The API is a modular monolith. Each area has a folder under
[`src/modules`](../apps/api/src/modules): `auth`, `workspaces`, `projects`,
`work-management`, `architecture`, `git`, `cicd` and `demo`. Most follow the same
layers:

```mermaid
flowchart LR
  routes["Routes<br/>HTTP, schemas, guards"] --> services["Services<br/>the rules"]
  services --> interface["Repository interface"]
  interface --> prisma["Prisma version<br/>production"]
  interface --> memory["In-memory version<br/>most tests"]
```

- **Routes** check the shape of a request with a JSON schema and turn errors into
  responses. The schemas also produce the API documentation at `/docs`.
- **Services** hold the rules, such as "a feature needs an epic" or "this state
  cannot move to that one". They do not know about HTTP or Prisma.
- **Repositories** read and write. Each has an interface with two versions.

[`app.ts`](../apps/api/src/app.ts) assembles the application from whatever it is
given and uses in-memory repositories for the rest.
[`server.ts`](../apps/api/src/server.ts) passes in the real ones. Dependencies are
plain constructor arguments; there is no injection framework.

### The path of a request

Take a developer moving a card to Done:

1. **Rate limit.** 300 requests a minute for each signed-in person, so that people in one
   office do not stop each other, and 600 for all of them at one address. Whoever is not
   signed in, or sends a token that is not genuine, has 100 for the address. A person's
   assistants have 300 of their own. Wrong passwords have
   limits of their own: 10 in 15 minutes for one account from one address, 50 for one
   address, and 100 an hour for one account from everywhere. An address may make 20
   accounts an hour.
2. **Who is it?** The access token is verified. A bad or expired one counts as
   not signed in.
3. **Are they in this workspace?** The
   [workspace guard](../apps/api/src/modules/workspaces/plugins/workspace-tenant.plugin.ts)
   loads their membership. If there is none, the answer is `404`, the same as for a
   workspace that does not exist.
4. **Is their role high enough?** If not, `403`.
5. **Is the move allowed?** The service loads the item *within that workspace*
   and looks for a transition between the two states in the item's workflow.
6. **Write.** The item is updated and a history entry records who did it.

## Keeping workspaces apart

A workspace is the tenant: every project, item, commit and decision carries a
`workspaceId`. Two checks protect it.

- **At the door**, the workspace guard described above.
- **At the data**, lookups inside a workspace take the workspace id as well as the
  record's id. The id of someone else's item finds nothing.

Roles are ordered `OWNER` > `ADMIN` > `DEVELOPER` > `VIEWER`, and a route or service
names the lowest one it accepts. A workspace always keeps at least one owner. That
check locks the workspace row first, so two owners leaving at the same moment
cannot both succeed.

The web app hides buttons people cannot use, but only for convenience. The server
decides.

## Signing in

- **Passwords** are hashed with Argon2id.
- **Access tokens** are signed JWTs that last 15 minutes. The API verifies them
  without asking the database.
- **Refresh tokens** are random values that last 30 days. Only a SHA-256 hash is
  stored. Each works once: using it swaps it for a new one in a single update, so
  the same token cannot be used twice.
- **Signing out** revokes the session, so its refresh token stops working.
- **Changing the password** needs the current one, and revokes every other session in
  the same transaction. Each account gets five tries in 15 minutes.
- **Access keys** are for tools, not people. A key acts for one person in one
  workspace, and the API above refuses it. Only a hash is stored. A key ends when it
  is deleted, when its owner leaves the workspace, or when they change their password.
- **Assistants** such as Claude sign in through the browser (OAuth 2.1 with PKCE): the
  person sees who asks, picks a workspace and presses Allow. A connection acts for one
  person in one workspace, only at `/mcp`, and ends in the same ways as a key.
  - The answer can go to Claude's own address or to a program on the person's computer,
    and nowhere else. Codex, Gemini CLI, VS Code and OpenCode take it on the computer. One whose
    answer goes through its maker's website, such as Antigravity, needs an access key.
  - The tokens are signed and never stored. The connection's row says which count, so
    removing the row ends them at once.
  - An access token lasts an hour. Each renewal retires the refresh token before it, but
    only once the assistant has used the newer one: the free server sleeps, and an answer
    lost on the way must not sign anyone out. An older one that turns up after that is in
    two hands, and ends the connection.
  - The server's own address is configured (`PUBLIC_ORIGIN`), never read from a request.

When a request gets a `401`, the web app refreshes once and repeats the request. All
tabs share one sign-in, so a browser lock lets one tab refresh while the others wait
and use its new tokens. Only a refused refresh token returns people to the sign-in
page. If the server cannot be reached, they stay signed in and see the error.

## Two people on one text

Changes to different fields of an item never get in each other's way: only the changed
field is written. For a title or a description, the client says which text it started from.
A description is long, so a short hash (`descriptionVersion`) stands for it.

If that text changed since, the API answers `409` with the item as it is now and saves
nothing. The check is part of the database update itself, so of two saves at the same
moment exactly one goes through. The web app then keeps both texts on screen and asks.

## Where a project stands

One service, `modules/project-standing`, answers "where did the work stop?" for the
project's Status page and for Claude, so the two cannot disagree. The answer is put together
each time from comments, linked commits, item history, decisions and the notes people leave
about the project as a whole.

- Those notes are only ever added. The newest counts, and is marked when work went on after
  it.
- An item with others below it only groups them and is not counted as work.
- An item in progress with no comment, no commit, and no edit since it was last moved is
  marked as such and never shown as the place where the work stopped.
- Only commits that name an item are known. Work pushed without a key does not show up.
- What happened is one list of all of these. What one person does in a row is told as one
  thing: thirty items written down, one item moved over two states, four fields filled in.
  Otherwise a single plan would push everything else out.
- When somebody was last here is kept in their browser and not on the server: nobody else
  can see who looks at what, and another device starts afresh.

## Ideas

An idea is an item with a date in `ideaSince`. It keeps its key, comments and history when it
becomes work, and nothing has to be copied.

- It has a state like any item, one from before the work begins, but is on no board and in no count, on the server and
  in the app alike.
- **Any move makes it work**, in the same write: by a person, by Claude or by a commit that
  names it. A commit older than the idea does not, because somebody put it aside after that.
- Only an item nobody has begun, with nothing in it, can become an idea, and nothing can be
  put below one. Otherwise work would be counted that no screen shows.

## Search

One request looks through items, comments, notes on projects, commits and decisions of a
workspace and answers with at most 20 of each and the piece of text around the word.

- It looks for the letters as they were typed, also inside words. PostgreSQL's own text
  search would drop endings by the rules of one language, which fits neither code nor a team
  that writes in several.
- Without an index it reads every text of the workspace. That is fine for thousands of
  them; a trigram index is the next step when it is not.
- What someone searched for is in no log, and a commit's email address is in no answer.

## Changing an item's type

An item keeps its key, comments and history when a task turns out to be a bug.

- The new type, what the item belongs to and what is in it are checked together, so the type
  and the parent can be sent in one request. A task becomes a feature only with an epic.
- The change is stored only if type and parent are still what was checked. An item added
  inside at the same moment is not seen by this.

## Commits that move items

Off until an admin or owner switches it on for a repository. Then the first commit that
names an item starts it, and "closes CR-42" on the default branch finishes it.

- **Items move in the name of whoever switched it on**, never of the commit's author, whose
  address anyone can make up. The history names the commit. When that person is no longer an
  admin, it stops.
- So **everyone who can push to the repository can move items of the workspace** with that
  admin's rights, also through steps a workflow keeps for admins.
- An item takes the steps its workflow allows, one after the other. Without a way there it
  stays.
- **A person's decision wins.** Each commit closes an item once, however often GitHub sends
  it, and a commit made before someone moved the item back does not move it again.
- A plain "fix CR-42" is a mention: it is often only a part of the work.

## The history of an item

Each change adds one entry that names the fields that changed, with the old and the new
value in the words of that day, so it still reads right after a team or a parent is
renamed. A save that changes nothing adds none. Of a description only the replaced text is
kept, because the newer one is in the item or in the next entry. So **removing something
from a description does not remove it from the history**; deleting the item does.

## Assistants such as Claude

`/mcp` speaks the Model Context Protocol, so an assistant can read and update the work.

- A connection or an access key decides whom a request acts for and in which workspace. Changes go through
  the same services as the web app, as that person, so the same rules apply. The history
  marks changes to items, comments, notes and proposed decisions as done through it, by name: "Ada through
  Claude Code". The name is what the assistant calls itself; the person is who signed in.
  With an access key there is no name, only "an assistant".
- The tools take the names people use, such as `CR-42` or "In Progress". A refusal says
  what to do instead, so the assistant can correct itself.
- **There is no tool that deletes, invites, changes roles or accepts decisions.** An
  assistant reads text that other members wrote, and such text could try to steer it.
- Every request stands alone. Nothing is kept between two of them, and no connection stays
  open.

## How it is tested

- **Fast tests** run the real routes and services on in-memory repositories.
- **Integration tests** use a real PostgreSQL for what memory cannot prove: locks,
  transactions, cascading deletes and constraints.
- **CI** applies the migrations to an empty database, typechecks, runs every test
  and builds both apps. It then builds the container, starts it on another empty
  database and exercises it over HTTP. It also proves that the container refuses to
  start when a migration fails, and that a database backup can be restored.

## How it is deployed

A change reaches `main` through a pull request with a green check. Render then builds
the [`Dockerfile`](../Dockerfile), and the new container applies pending migrations
before it starts serving. If that fails, the old version stays up.

Old and new versions share the database for about a minute, so migrations have to
work with the code that is already running
([the rules](DEPLOY.md#writing-migrations-that-are-safe-to-deploy)).

## Decisions and what they cost

| Decision | Why | The cost |
|---|---|---|
| The API serves the web app | One origin: no CORS, one thing to deploy | The two cannot be deployed or scaled separately |
| A modular monolith | One person, one database, simple calls between modules | Only convention keeps modules apart |
| Two versions of each repository | Most tests need no database, and rules stay free of Prisma | Both must behave alike. The in-memory one cannot show locking or constraint bugs, so those need integration tests |
| Access tokens checked without the database | No session lookup on every request | After signing out or a password change, an access token still works until it expires, up to 15 minutes |
| `404` instead of `403` for outsiders | Does not reveal which workspaces exist | A mistyped address and a missing permission look the same |
| Migrations run when the container starts | Render's free plan has no separate step for them | Every migration must suit the old code too |
| `/health` ignores the database | A database outage must not make the host restart a healthy container | A separate `/ready` has to report the database |
| Free hosting only | This is a learning project with no budget | The service sleeps when idle, and the first visit is slow |

## Known limits

- **Tokens are kept in the browser's `localStorage`**, where a script injected into
  the page could read them. An httpOnly cookie for the refresh token is planned.
- **A change and its history entry are two separate writes.** A crash between them
  would leave the change without its entry.
- **Rate limits are counted in memory**, so they reset on a restart and would not be
  shared between several instances.
- **Lists are not paginated.** A board loads all of a project's items.
- **Commits, pull requests, pipelines and deployments can only be read in the app.** GitHub
  can send commits and pull requests through a webhook, and DevForge asks for those it missed while asleep (public
  repositories only); nothing sends builds and deployments.
- **Only two of the four DORA metrics exist**: deployment frequency and lead time.
  Change failure rate and time to restore need incident data. Lead time covers the
  commit each pipeline run names, not every commit that went out with it.
