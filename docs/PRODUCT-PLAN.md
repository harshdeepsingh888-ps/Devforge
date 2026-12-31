# DevForge plan: a strong portfolio project first, a sellable SaaS later

Status: **draft**, rewritten 2026-12-12 after the owner answered the open questions.
Time estimates are rough and assume one developer working with Claude.

## 1. Goal and constraints

These come from the owner and decide everything below:

- DevForge is a **personal learning project**. Nobody has asked for it, and there
  is no deadline.
- **No money is spent.** Everything runs on free tiers. A plan item that needs a
  paid service is out unless the owner changes that.
- Customers are not chosen ("a student, an engineering team, anyone").
- The aim that matters now: a **recruiter or interviewer who opens the GitHub repo
  or the live site should find a strong project**.
- It should stay **possible to sell as a SaaS later**, so nothing built now should
  make that harder. Building the commercial parts is a later, optional track
  (section 6).

## 2. What a reviewer does in five minutes

Most reviewers decide quickly and in this order. The plan is built around it.

1. **The repository page.** Is the README clear, with screenshots and a working
   link? Is there CI, tests, a licence? Is the code laid out sensibly?
2. **The live site.** Does it load? Can they try it without signing up? Does it look
   finished, including on a phone?
3. **A few files.** Is the code tidy and typed? Are there tests? Is there thought
   behind the decisions (security, structure, trade-offs)?
4. **One thing that is not a clone.** What is the idea here beyond a Trello copy?

## 3. Where DevForge stood against that on 2026-12-12

Kept as written then. Most of it is done: see the [changelog](../CHANGELOG.md) and the
tables in section 5.

**Already strong:** TypeScript on both sides, Fastify and Prisma, about 320 tests
(about 238 in the API and 84 in the web app), CI on every pull request, a protected `main`, a history of
small reviewed pull requests, a deploy guide, a real README with screenshots, a
designed landing page, light and dark themes, role-based access checked on every
request, Argon2 password hashing, and a rate limit.

**Weak or missing, in the order a reviewer hits it:**

| What a reviewer meets | Problem |
|---|---|
| Live link | The free database is deleted about **2026-12-25**, and the site sleeps after 15 minutes. A recruiter who clicks after that sees an error or waits a minute. This is the most urgent item |
| Trying it | They must register to see anything. Most will not |
| Phone | The top bar overlaps and the board is awkward at 390px (checked 2026-12-12). Many first looks happen on a phone |
| The idea | The thread from work item to decision to commit to deploy exists only in the API, with no screens and no GitHub connection. Without it the product is a tracker |
| Repo hygiene | No `LICENSE`, `SECURITY.md`, `CONTRIBUTING.md`, or dependency-update bot |
| Architecture | There is a deploy guide but no short architecture write-up or recorded decisions |
| Everyday gaps | No search or filters, no due dates, no password reset |

## 4. Plan (all free)

Order matters more than the dates.

### Phase A: keep it alive (do before 2026-12-25, about 1 week)

- Move the database to a free PostgreSQL that does not expire. Neon's free plan is
  the likely choice, but **check its current limits and that the Prisma 7 `pg`
  adapter works with its connection settings before moving**. Supabase's free plan
  pauses after a week of inactivity, which is no better than now.
- Keep the web service warm with a free uptime monitor that calls `/health` every
  few minutes, so a visitor does not wait 30 to 60 seconds. Check Render's free
  hours still cover it.
- Keep a simple backup: a scheduled GitHub Action or a script that runs `pg_dump`
  and stores the file where the owner can get it.
- Update `docs/DEPLOY.md` and the README's demo section to match.
- Exit: the live site works on 2026-12-26 and a restore from the backup has been
  tried once.

### Phase B: first impression (about 1 to 2 weeks)

- **A "Try the demo" button** on the landing page and sign-in page that opens a
  pre-filled workspace with no sign-up. It needs a decision: a shared read-only
  workspace, or a fresh throwaway account created per visit and cleaned up. The
  second is more convincing but needs cleanup and abuse limits.
- A short screen recording or GIF at the top of the README.
- Fix the phone layout: top bar, board (one column at a time or snap scrolling), card
  actions without hover, work item panel, members panel, and a pass on the landing
  page on a phone. Check on a real phone.
- Add `LICENSE`, `SECURITY.md`, `CONTRIBUTING.md`, issue templates, and Dependabot.
- Exit: a stranger can see a populated, working app in two clicks on a phone or a
  laptop.

### Phase C: show depth, the thread (about 4 to 6 weeks)

This is the part that makes DevForge more than a clone.

- Short readable item keys (for example `CHK-42`).
- A **GitHub webhook receiver** (a GitHub App, or a plain webhook for a first
  version) that records pushes, pull requests and deployments and links them to
  items by key. Webhooks and GitHub Apps are free.
- Work item screen shows the decisions, commits, pull requests and deploy behind it.
- Screens for decisions (ADRs): list, write, accept, reject, link to items.
- A delivery dashboard (deploy frequency, lead time, change failure rate) fed by real
  data.
- Dogfood it: keep DevForge's own decisions as ADRs in a DevForge workspace and link
  to them from the README.
- Exit: connect this very repository and watch its commits and deploys appear on
  work items.

### Phase D: engineering story (alongside C, small pieces)

- A one-page `docs/ARCHITECTURE.md` with a diagram: modules, request flow, auth and
  token model, how tenancy and roles are enforced, how it is deployed.
- A short "decisions" list of real trade-offs already made (single origin in
  production, in-memory repositories for fast tests alongside a real database for integration tests).
- Test coverage report and badge, and the smoke test shown in CI.
- A `CHANGELOG` (done, by date; there are no tagged releases).

### Phase E: product polish (as time allows)

- Search and filters, due dates, labels.
- Password reset (needs email: a free email tier, or a
  console-only mode in development), email verification.
- Workspace admin panel (already on the roadmap), then the operator console with an
  audit trail.

## 5. Missing features

"Now" means it helps the portfolio goal in Phases A to D. "Polish" is Phase E.
"Later" belongs to the commercial track in section 6. "Verified absent" means I
searched the database schema and API and found nothing; "not found" means I did not
find it in the web app but did not check exhaustively.

### The thread (the idea)

| Feature | When | State |
|---|---|---|
| Readable item keys (`CHK-42`) | Now | Done (2026-12-29). They cannot be renamed |
| GitHub webhook or App recording commits, pull requests, deploys | Now | Commits: done (2026-12-29), set up on the GitHub screen. Pull requests: done (2026-12-31). Deploys: not yet |
| Commits and PRs linked to items from those keys | Now | Commits: done. The schema has no pull requests |
| Work item screen showing decisions, commits, PRs, deploys | Now | Done, except pull requests: the schema has none |
| Decisions (ADR) screens | Now | Done: list, write, accept, reject, link (2026-12-27) |
| Delivery dashboard | Now | Done: the Delivery screen (2026-12-27). Recovery time and failure rate need incident data that does not exist |
| Incident tracking | Later | Does not exist |
| GitLab and Bitbucket | Later | Schema names the providers; nothing implemented |

### Everyday tracking

| Feature | When | State |
|---|---|---|
| Search and filters | Polish | Done, on the board and the list |
| Due dates | Polish | Verified absent |
| Labels | Polish | Verified absent |
| Edit and delete your own comments | Polish | Done (2026-12-27). Admins and owners can delete anyone's |
| Attachments, @mentions, reactions | Later | Verified absent |
| Import from Jira, Linear or CSV | Later | Verified absent |
| Sprints, roadmap, custom workflows and fields | Later | Workflow model exists; no editor found |

### Accounts and security

| Feature | When | State |
|---|---|---|
| Password reset | Polish | Verified absent. People can change a password they know, not reset one they forgot |
| Email verification | Polish | Verified absent |
| Profile and settings page | Polish | Done (2026-12-30): name and password. Changing the email waits for email verification |
| Two-factor, Google and GitHub sign-in | Later | Verified absent |
| API keys or access tokens | Later | Done (2026-12-30) for assistants: one person, one workspace, only at `/mcp` |
| SSO | Later | Verified absent |
| Workspace audit log | Polish | Verified absent (item history exists) |

### Notifications and integrations

| Feature | When | State |
|---|---|---|
| Email for invitations and assignments | Polish | Verified absent. Invitations are links the owner sends |
| In-app notifications, Slack, outgoing webhooks | Later | Verified absent |

### Responsive design and mobile

Checked at 390 x 844 in a desktop browser, last on 2026-12-27. Never on a real phone.

| Feature | When | State |
|---|---|---|
| Top bar that fits a phone | Now | Done |
| Board that works on a small screen (columns scroll sideways, next column cut off) | Now | **Seen**: usable but awkward |
| Move a card on a touch screen without dragging | Now | Done, from the card's menu. Not checked on a touch device |
| Touch-sized tap targets, no hover-only actions | Now | Done |
| Work item panel on a phone | Now | Works, full screen |
| Members panel, workspace and project pages on a phone | Now | Not checked |
| Landing page on a phone | Now | Not checked since the redesign |
| Tablet layouts | Polish | Not checked |
| Installable web app (PWA) | Later | Verified absent |
| Native apps | Later | Not recommended |

What exists: a menu button replaces the sidebar on small screens, list rows stack below
the `xl` breakpoint, the work item panel is full height.

### Reliability and showing it works

| Feature | When | State |
|---|---|---|
| Free non-expiring database and a keep-warm monitor | Now | Free database expires about 2026-12-25; the site sleeps |
| Backup and a tested restore | Now | None |
| One-click demo | Now | Not there |
| `LICENSE`, `SECURITY.md`, `CONTRIBUTING.md`, Dependabot | Now | Verified absent in the repository |
| Architecture write-up and recorded decisions | Now | Only the deploy guide |
| Coverage badge, changelog, tagged releases | Now | Not there |
| Staging environment | Later | None |
| Error tracking and uptime alerts beyond the free monitor | Later | Not started |
| Load test | Later | Not done |

## 6. The commercial track (later, optional)

Nothing here is needed for the portfolio goal and most of it costs money or needs a
legal entity. It is listed so that choices made now do not block it.

- Plans, trial and seat limits, and billing. Stripe has a **free test mode**, so a
  convincing billing flow can be built and shown without charging anyone.
- Operator console, audit trail, data export and deletion (also good engineering to
  show).
- Terms, privacy policy and a data processing agreement, which a lawyer should read.
- A company entity, tax handling (a merchant of record such as Paddle takes VAT off
  your plate), and support.
- Paid hosting with managed backups, a staging environment, error tracking.
- Customer discovery: talk to ten teams before building anything for them.

## 7. Decisions

| Question | Answer |
|---|---|
| First customers | Undecided. "A student, an engineering team, anyone" |
| Support and sales | Not now. It is a learning project |
| Licence | Recommended: **MIT** now. As the only copyright holder the owner can license later versions differently, as long as no outside contributions are accepted under MIT first. A repository with no licence looks unfinished and legally cannot be reused |
| Monthly spend | **Zero.** Free tiers only |
| Deadline | None. The only fixed date is the free database expiring about 2026-12-25 |

## 8. Risks

- **The live demo dies.** A broken link on a resume is worse than none. Phase A comes
  first because of this.
- **Free-tier limits change.** Check each service's current terms before moving.
- **Building the commercial parts too early.** Billing and legal work add nothing to a
  portfolio and take months. They wait.
- **Scope.** Section 5 is long. Anything not on the path of Phases A to D waits.
- **A demo account that anyone can write to.** One-click demo needs rate limits and a
  reset, or it fills with spam.
