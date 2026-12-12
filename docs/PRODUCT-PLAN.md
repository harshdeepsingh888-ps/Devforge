# DevForge as a paid SaaS: plan and missing features

Status: **draft for discussion**, written 2026-12-12. Nothing here is decided
until the open questions at the end are answered. Time estimates are rough and
assume one developer working with Claude.

## 1. Where we are

What a customer could use today (web app, covered by tests): accounts, workspaces
with invitation links, four member roles, projects, work items (epic, feature,
task, bug) with a board and a list view, a workflow with allowed transitions,
comments, and a history log that names the person.

What exists only in the API, with **no screens**: architecture decisions (ADRs) and
specs, repositories and commits, pipelines, runs and deployments, and a DORA
calculation. They only record what a client sends; nothing connects to GitHub or
a CI system.

What is not there at all: see section 3.

Where it runs: Render's free plan. The web service sleeps after 15 minutes, and the
free database is deleted about 30 days after creation, which for this one is
**around 2026-12-25** (details in [DEPLOY.md](DEPLOY.md)). It has no backups.

## 2. The product, and who pays for it

A work tracker on its own is not a reason to switch: Jira, Linear, Plane and GitHub
Projects already do that well. The part nobody does well for small teams is the
**thread**: a work item, the decision behind it, the commits that did it, the
deploy that shipped it, and the delivery metrics that come out of that. That is
exactly the part that has no screens yet.

Hypothesis to test (not yet validated):

> Engineering teams of about 5 to 30 people, and small consultancies who must show
> clients what shipped, will pay a per-seat price for one place where work,
> decisions and delivery are connected automatically.

Everything below is built to test that hypothesis cheaply before spending on
billing, legal work and support.

## 3. Missing features

Priority: **P0** blocks charging money, **P1** needed soon after or to keep
customers, **P2** later. "Verified" means I searched the database schema and API
code and found nothing; "not found" means I did not find it in the web app but did
not check exhaustively.

### The wedge (what makes it different)

| Feature | Priority | State |
|---|---|---|
| GitHub App: receive push, pull request and deployment events and record them automatically | P0 | Verified absent. The API stores commits and runs only if a client posts them |
| Short readable item keys (for example `CHK-42`) so a commit message or branch name can reference an item | P0 | Not found. Items only have long generated ids |
| Link commits and pull requests to work items automatically from those keys | P0 | API can link by id; no key parsing |
| Work item screen shows its decisions, commits, PRs and the deploy that shipped it | P0 | No screens |
| Decisions (ADR) screens: list, write, accept, reject, link to work items | P0 | API only |
| Delivery dashboard: deploy frequency, lead time, change failure rate, recovery time | P1 | Calculation exists in the API, no screen. Incident data needed for the last two does not exist |
| Incident tracking | P2 | Does not exist |
| GitLab and Bitbucket | P2 | The schema names providers; nothing implemented |

### Everyday work tracking

| Feature | Priority | State |
|---|---|---|
| Search and filters (assignee, state, type, priority, text) | P0 | Not found in the board or list |
| Due dates | P1 | Verified absent |
| Labels or tags | P1 | Verified absent |
| Attachments and images in comments | P1 | Verified absent |
| @mentions and reactions in comments | P1 | Verified absent |
| Edit and delete your own comments | P1 | Not checked |
| Bulk edit, keyboard shortcuts, drag between columns | P1 | Not checked |
| Sprints, cycles or milestones | P2 | Verified absent |
| Saved views, custom fields, custom workflows per project | P2 | The workflow model exists; no editor found |
| Import from Jira, Linear or CSV | P1 | Verified absent. Matters for switching |
| Roadmap and timeline view | P2 | Does not exist |

### Accounts and security

| Feature | Priority | State |
|---|---|---|
| Email verification | P0 | Verified absent |
| Password reset | P0 | Verified absent. Auth routes are register, login, refresh and logout only |
| Profile and settings page (name, avatar, change password, delete account) | P0 | Not found |
| Two-factor authentication | P1 | Verified absent |
| Sign in with Google or GitHub | P1 | Verified absent |
| SSO (SAML or OIDC) | P2 | Verified absent. Wanted by larger customers |
| API keys or personal access tokens | P1 | Verified absent |
| Audit log of who changed what in a workspace | P1 | Verified absent for workspace-level actions; work item history exists |
| Per-tenant rate limits and abuse controls | P1 | A global limit exists (100 requests a minute per IP) |

### Notifications and integrations

| Feature | Priority | State |
|---|---|---|
| Transactional email (invitations, assignments, mentions, password reset) | P0 | Verified absent. Invitations are links you send yourself |
| In-app notifications | P1 | Verified absent |
| Slack or Teams notifications | P1 | Verified absent |
| Outgoing webhooks | P1 | Verified absent |
| Public API documentation and versioning | P1 | Swagger exists at `/docs`; no stability promise |

### Running a business

| Feature | Priority | State |
|---|---|---|
| Plans, trial and seat limits (entitlements) | P0 | Verified absent |
| Billing and invoices (Stripe, or a merchant of record such as Paddle) | P0 | Verified absent |
| Workspace admin panel (rename, delete, transfer ownership, usage) | P0 | Not found. Already on the roadmap |
| Platform operator console and audit trail (find a customer, support, suspend) | P0 | No global role exists yet. Already on the roadmap; design first |
| Data export and account or workspace deletion | P0 | Verified absent. Needed for privacy law |
| Terms of service, privacy policy, data processing agreement, subprocessor list | P0 | Not started |
| Status page, uptime alerts, error tracking | P0 | Not started |
| Product analytics (activation, retention) | P1 | Verified absent |
| Help centre and in-app onboarding | P1 | Not started |

### Responsive design and mobile

Checked at a 390 x 844 phone width on 2026-12-12, signed in, light theme. The app is
partly responsive and not yet usable day to day on a phone.

| Feature | Priority | State |
|---|---|---|
| Top bar that fits a phone: the breadcrumb ("Checkout Revamp") currently overlaps the theme switch and action icons | P0 | **Seen broken** at 390px |
| Board that works on a small screen: columns scroll sideways with the next column cut off, no snapping or column switcher | P0 | **Seen**: usable but awkward |
| Move a card on a touch screen without a drag (a menu or a swipe) | P0 | Not checked on a touch device |
| Touch-sized tap targets (at least 44px) and no hover-only actions | P1 | Not checked. Card "Move" and trash actions appear on hover |
| Work item panel on a phone | P1 | Opens full-screen with a sliver of the board visible, and works. Story points field is clipped ("Unestimated") |
| Members panel, workspace and project pages on a phone | P1 | Not checked |
| Landing page on a phone | P1 | Not checked since the redesign; the hero motion and the three-column sections were written with it in mind but not tested |
| Tablet layouts (768 to 1024px) | P1 | Not checked |
| Installable web app (PWA): home-screen icon, offline shell | P2 | Verified absent |
| Native mobile apps | P2 | Not recommended until the web app is good on a phone |

What exists: a menu button replaces the sidebar on small screens, list rows stack
below the `xl` breakpoint, and the inspector becomes a full-height panel.

### Reliability and operations

| Feature | Priority | State |
|---|---|---|
| Paid hosting, managed PostgreSQL with automatic backups and a tested restore | P0 | Free database, no backups, expires about 2026-12-25 |
| A staging environment that mirrors production | P0 | None |
| Zero-downtime deploys and a rollback procedure | P1 | Deploys on every merge to `main`; rollback not written down |
| Load test and a basic security review before launch | P0 | Not done |
| Pagination on large lists | P1 | Not checked |
| Cold-start fix (the free plan sleeps) | P0 | Disappears with paid hosting |

## 4. Plan

Order matters more than dates. Each phase ends with something that can be shown to
a real person.

### Phase 0: validate and keep the lights on (weeks 1 to 3)

- Talk to about ten teams in the target group. Ask how they track decisions and
  measure delivery today and what they pay for it. Do not demo first.
- Put a waitlist on the landing page (needs an email capture and a place to store
  it).
- **Decide the database before 2026-12-25**: move to a paid managed PostgreSQL, or
  accept that the demo is wiped and rebuilt.
- Exit: a yes or no on the hypothesis, and 5 or more teams willing to try a beta.

### Phase 1: a hosted base people can rely on (weeks 2 to 6)

- Paid hosting, backups with a tested restore, staging, error tracking, uptime
  alerts.
- Email provider; email verification, password reset, invitation and assignment
  emails; profile and settings page.
- Workspace admin panel.
- Search, filters and due dates.
- A phone-friendly top bar, board and work item panel, with a manual check on a real
  phone.
- Exit: you could put your own real project on the hosted site without worrying, and
  use it from your phone.

### Phase 2: the wedge (weeks 6 to 12)

- Readable item keys.
- GitHub App with webhooks for commits, pull requests and deployments, linked to
  items by key.
- Work item screen shows decisions, commits, PRs and deploys. Decision screens.
  Delivery dashboard.
- Exit: a team connects a repository and sees real deploys on real work items with
  no manual entry. This is the feature that decides whether the product is worth
  paying for.

### Phase 3: ready to charge (weeks 10 to 14)

- Plans, trial, seat limits, billing. Operator console with an audit trail. Data
  export and deletion. Legal documents. Security review and load test.
- Exit: a stranger can sign up, start a trial, pay, and cancel without help from you.

### Phase 4: private beta, then price (weeks 14 onward)

- 5 to 10 teams, free, in exchange for feedback and permission to show their results.
- Set price from what they say they would pay. Typical range for this kind of tool is
  roughly $8 to $12 per seat per month with a free tier for small teams; treat that as
  a starting guess, not a finding.
- Later, driven by what customers ask for: SSO, two-factor, Slack, API keys, import
  from Jira and Linear.

## 5. What is not engineering

I can write most of the code. These are yours:

- Finding and talking to customers, and doing support.
- A company entity, a bank account, and an accountant. Selling through a merchant of
  record takes VAT and sales tax off your plate; direct Stripe billing does not.
- Final legal text. I can draft terms and a privacy policy as a starting point, but a
  lawyer should read them before real customers' data is involved.
- Deciding the licence (open source, open core, or closed) before accepting outside
  contributions. The code is self-hostable today.

## 6. Risks

- **The wedge may not matter to buyers.** Phase 0 exists to find out before months of
  work. If teams only want a cheaper tracker, this is not a viable product.
- **Crowded market.** Competing on "another tracker" loses. Competing on the connected
  thread is the only angle that has a chance.
- **Single point of failure.** One developer and a free-tier host. Backups and a
  restore test come before any paying customer.
- **Security and privacy.** Customers' work data is sensitive. A breach early is
  likely fatal. The operator console, audit trail and security review are not
  optional extras.
- **Scope.** Section 3 is long. Anything not on the path to the Phase 2 and Phase 3
  exits waits.

## 7. Open questions

1. Who are the first customers: engineering teams, consultancies, or something else?
2. Do you want to run support and sales yourself, or is this a project to learn from
   and maybe sell later?
3. Open source, open core, or closed?
4. How much will you spend per month on hosting and tools before there is revenue?
5. What is the deadline, if any, for having paying customers?
