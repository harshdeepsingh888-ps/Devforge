# Deploying DevForge to Render

One web service (the API and the web app, built from the `Dockerfile`) described
in [`render.yaml`](../render.yaml), and a free Neon PostgreSQL project that is
set up by hand (see [Moving the database to Neon](#moving-the-database-to-neon-free-does-not-expire)).
Every commit that reaches `main` and passes CI is deployed automatically.

Menu names in the Render dashboard change from time to time. If a label below
does not match, look for the closest one.

## One-time setup (about 15 minutes)

1. **Make sure `main` is green.** The Actions tab should show the
   latest run on `main` passing.
2. **Create a Render account** and connect it to your GitHub account. Only the
   `Devforge` repository needs access.
3. **Create the Blueprint.** In the dashboard choose **New > Blueprint**, pick
   the `Devforge` repository and the `main` branch, and apply it. Render reads
   `render.yaml` and creates the web service. It asks for the value of
   `DATABASE_URL`: create the Neon project first (steps 1 to 2 of
   [Moving the database to Neon](#moving-the-database-to-neon-free-does-not-expire))
   and paste the direct connection string there.
4. **Wait for the first deploy.** The first build takes several minutes. In the
   service's **Logs** you should see, in this order:
   - `Applying database migrations before starting the API.`
   - `All migrations have been successfully applied.`
   - `Server listening at ...`

   If it stops after the migration step with `Not starting the API`, the
   migration failed: the message above it says why, and the previous version
   (if any) keeps serving.
5. **`TRUST_PROXY` is already set** in `render.yaml` to the value measured on
   the first deploy (below). Only repeat the measurement if Render changes how
   many proxies sit in front of services.

## Check that it works

From any machine with Node 24, with the URL Render shows at the top of the
service page:

```powershell
node apps/api/scripts/smoke.mjs https://YOUR-SERVICE.onrender.com --web
```

It only reads: `/health`, `/ready`, the page, a script and its cache header, a
client-side route, and the two 404 cases. It does not create users, so it is
safe against the live database. A free service that has gone to sleep needs
about a minute to wake, so add `--wait=120` if the first run times out.

## Calibrate `TRUST_PROXY`

Render does not document how many proxies sit in front of a service, so measure
it once. Getting it wrong in either direction is bad: too low and every visitor
shares one rate-limit bucket, too high and a client can choose its own bucket by
sending a forged `X-Forwarded-For` header.

This is the procedure used on the first deploy. To repeat it, first add
`LOG_CLIENT_ADDRESS` with the value `true` on the service's **Environment**
page, which makes the log show the two fields in step 3. Remove it afterwards:
addresses are personal data.

1. Find your public IP address (search "what is my IP").
2. Send one request with a forged header:

   ```powershell
   curl.exe -H "X-Forwarded-For: 203.0.113.99" https://YOUR-SERVICE.onrender.com/health
   ```

3. In the service's **Logs**, find the matching `Request completed` line. It
   has two extra fields, `ip` and `forwardedFor`. `forwardedFor` reads like
   `203.0.113.99, <your IP>` possibly followed by more addresses.
4. Count the addresses **after** your own IP and add one. That is the number of
   proxies in front of the service, and it is the value for `TRUST_PROXY`:
   - `203.0.113.99, <your IP>` gives `1`
   - `203.0.113.99, <your IP>, <another address>` gives `2`
5. Set `TRUST_PROXY` to that number (in `render.yaml`, via a pull request, so
   the file stays the source of truth). Render redeploys after the merge.
6. Repeat step 2. The logged `ip` must now be **your own address**, not
   `203.0.113.99`. If it is the forged one, the number is too high: lower it.
   Then remove `LOG_CLIENT_ADDRESS` from the service.

If you cannot tell which address is yours, stop and ask rather than guess.

### Measured on the first deploy (2026-11-25): `TRUST_PROXY=3`

A request with a forged header arrived with `forwardedFor` of
`<forged>, <client>, <Cloudflare address>, <Render internal address>`, and the
socket peer (`ip` with trust off) was `127.0.0.1`. That is three proxies, so
`render.yaml` sets `TRUST_PROXY` to `3`. Plain requests showed the same shape,
which is how the client address was told apart from the forged one.
`trust-proxy-render.test.ts` pins this chain, including what a count that is
too low or too high would do.

The socket peer must also be an internal address (loopback or private), or no
header is believed at all. On a host where the last proxy connects from a public
address, every visitor would share one bucket: extend `trust-proxy.ts` first.

Re-measure if the logged `ip` of a normal request stops being the visitor's own
address. That would mean Render changed the number of proxies in front of
services. Too low is the quieter failure: everyone shares one rate-limit bucket.
Too high is the dangerous one: a caller can choose its own.

The value was checked on the live service the same day: with a forged
`X-Forwarded-For`, the logged `ip` was the caller's real address and the forged
one was ignored. `LOG_CLIENT_ADDRESS` was then removed from `render.yaml`, and
from the service by hand (2026-12-06), so client addresses are no longer
logged. Set it temporarily (in the Render dashboard) if you ever need to
re-measure.

**Removing a variable from `render.yaml` does not remove it from the running
service.** A Blueprint sync adds and changes variables but never deletes one.
After the file change was merged, the live service kept logging `ip` and
`forwardedFor` until the variable was deleted on its **Environment** page.
Whenever a variable is removed from `render.yaml`, delete it there too, then
check the logs.

## Things to know about the free plans

- **Render's free database is deleted 30 days after it is created** (with a 14
  day grace period), and has no backups. The live demo no longer uses it: it was
  [moved to a free Neon database that does not expire](#moving-the-database-to-neon-free-does-not-expire).
  Neon's free plan has its own limits (storage, compute hours, idle after 5
  minutes); see [Backups](#backups).
- **The free web service sleeps after 15 minutes without traffic** and takes
  about a minute to wake. The first visit after a quiet spell is slow. An
  [outside pinger](#keeping-the-service-awake) can keep it awake.
- **Free instance hours are limited** per month across all free services. If
  they run out, free services are suspended until the next month.

## Moving the database to Neon (free, does not expire)

Render's free database is deleted after 30 days. Neon's free PostgreSQL has no
expiry date, so the demo can keep running. The web service stays on Render; only
`DATABASE_URL` changes.

What the free Neon plan gave when this was written (2026-12-12, check
<https://neon.com/pricing> before relying on it): 1 GB of storage per project,
100 compute hours a month, and the database goes idle after 5 minutes without
queries and wakes on the next one. Writes fail if the 1 GB is full. For a demo
with a few users that is plenty.

**Your existing data cannot be copied over.** The old Render database was created
with `ipAllowList: []`, which blocks every connection from outside Render, and
the free plan has no shell. So the new database starts empty: accounts and
workspaces made on the live demo have to be created again. Nothing in the demo
is meant to be kept.

This is how the live demo was moved on 2026-12-12. `render.yaml` no longer
contains a database, and `DATABASE_URL` is `sync: false`, so Render never
overwrites the value you set.

Steps:

1. **Create a Neon account and a project.** Choose the region closest to Render's
   Singapore region (the demo's visitors then wait less per query) and PostgreSQL
   16, the version CI tests against.
2. **Copy the connection string** from the project's **Connect** panel. Use the
   **direct** one (the host has no `-pooler` in it), because `prisma migrate deploy`
   takes a lock that a transaction pooler can break. It ends in
   `?sslmode=require`. Change that to `sslmode=verify-full`: the `pg` driver treats
   `require` as `verify-full` already and prints a warning about it, so this says
   what really happens. If the string also has `channel_binding=require`, remove
   that part unless you have tested it with this app.
3. **Try it from your own machine first.** In a PowerShell window, set the
   variable for that window only (do not put it in a file in the repository) and
   apply the migrations:

   ```powershell
   $env:DATABASE_URL = "paste the Neon connection string here"
   npm run db:migrate
   ```

   Look for `All migrations have been successfully applied.` An error about TLS or
   certificates, or about a lock, means stop and fix that before touching Render.
   A set environment variable wins over `apps/api/.env`, so this does not touch
   your local database. Close the window afterwards.

   Prisma's `P1001: Can't reach database server` is different: on one Windows
   machine it appeared even though the app's own driver (`pg`) connected to the
   same string in about a second. If that happens to you, the step is not worth
   fighting. Go on to step 4: Render applies the migrations itself on start, and a
   failed deploy leaves the previous version running.
4. **Point Render at it.** In the Render dashboard open the `devforge` service,
   **Environment**, and replace the value of `DATABASE_URL` with the Neon string.
   Save. Render redeploys, runs the migrations against Neon on start (see
   `RUN_MIGRATIONS_ON_START`) and serves from it.
5. **Check it:** run the smoke test above, then register an account on the live
   site and sign in with it.
6. **Clean up.** After the first sync of the new `render.yaml`, open
   **Environment** once more and confirm `DATABASE_URL` still holds the Neon
   string. Then delete the old `devforge-db` database in the Render dashboard
   yourself, once you are sure nothing in it is needed (Render may also offer to
   remove it when it applies the Blueprint; accept only if the Neon check passed).

Two things behave differently afterwards. The first request after a quiet spell
can take a second or two longer while Neon wakes. And `/health` still does not
touch the database, so the keep-awake ping below does not use up Neon's hours;
never point the ping at `/ready`, which does.

## Backups

The free Neon plan only keeps a short history for restoring (check how long on
their pricing page), so the repository takes its own backup.

`.github/workflows/db-backup.yml` runs `scripts/db-backup.sh` every night (03:17 UTC,
give or take: GitHub's scheduler is not punctual) and on demand. Each run:

1. dumps the application's tables (`public` schema) with `pg_dump`, the same major
   version as the Neon server (16);
2. **restores the dump into a scratch PostgreSQL and compares the tables and
   migration count**, so every backup is proven to load, not just written;
3. encrypts the dump with your **public** certificate and uploads only the
   encrypted file as a workflow artifact, kept for 14 days.

Why encrypted: the repository is public, so anyone signed in to GitHub can
download its artifacts, and a dump holds email addresses and password hashes. The
certificate can only lock. The private key that unlocks stays on your computer.
CI runs the same script against a throwaway database on every pull request, with a
throwaway key, so a broken script is caught before it matters.

### One-time setup (you do this; nothing here is stored in the repository)

1. **Make a key pair.** In PowerShell, in a folder that is *not* the repository:

   ```powershell
   & "C:\Program Files\Git\usr\bin\openssl.exe" req -x509 -newkey rsa:4096 -nodes -days 36500 -subj "/CN=devforge-backup" -keyout devforge-backup-key.pem -out devforge-backup-cert.pem
   ```

   `devforge-backup-cert.pem` is the public part. **`devforge-backup-key.pem` is the
   private part: keep a copy somewhere safe and off GitHub** (a password manager
   attachment, an encrypted drive). Lose it and every backup is unreadable. Never
   put it in the repository or paste it anywhere.
2. **Add the certificate as a secret.** In the repository: **Settings**, **Secrets
   and variables**, **Actions**, **New repository secret**. Name
   `BACKUP_ENCRYPTION_CERT`, value: the whole contents of
   `devforge-backup-cert.pem` (including the BEGIN and END lines).
3. **Add the database connection as a secret.** Same page, name
   `BACKUP_DATABASE_URL`, value: the Neon **direct** connection string (no
   `-pooler` in the host), as in step 2 of
   [Moving the database to Neon](#moving-the-database-to-neon-free-does-not-expire).
   If the first run complains about the server certificate, change
   `sslmode=verify-full` to `sslmode=require` in this secret only. Until both
   secrets exist, the workflow does nothing and says so in its log.
4. **Run it once by hand.** **Actions**, **Database backup**, **Run workflow**. A
   good run ends with `Restore check passed: N tables` and shows an artifact
   called `devforge-db-backup`.

Each run wakes the Neon database for about a minute, a small part of its 100 free
compute hours a month. Start the workflow by hand before anything risky; GitHub
also turns scheduled workflows off after 60 days without repository activity.

### Restoring

1. Download the artifact from the run's page (it arrives as a zip with one
   `devforge-<date>.dump.cms` file) and unzip it.
2. Decrypt it with your private key (use the real file name):

   ```powershell
   & "C:\Program Files\Git\usr\bin\openssl.exe" cms -decrypt -binary -inform DER -in devforge-20261219T031700Z.dump.cms -inkey devforge-backup-key.pem -out devforge.dump
   ```
3. Load it into an **empty** database (a new Neon project or branch, or a local
   one), with the connection string set as in the Neon steps above:

   ```powershell
   docker run --rm -v "${PWD}:/t" postgres:16 pg_restore --no-owner --no-privileges --dbname "$env:DATABASE_URL" /t/devforge.dump
   ```

   If it says the schema `public` already exists, add `--clean --if-exists`.
4. Point the Render service's `DATABASE_URL` at it, as in the Neon steps.

The decrypted `devforge.dump` is a plain copy of everything. Delete it when you
are done and never upload it anywhere.

### A plain dump by hand

For a quick copy before a risky change, with Docker installed and the connection
string set, this writes a plain SQL file to your own computer:

```powershell
docker run --rm postgres:16 pg_dump "$env:DATABASE_URL" > devforge-backup.sql
```

Keep that file out of the repository and never attach it to a GitHub Actions run
or a release (it is not encrypted).

## Keeping the service awake

Two things can call `/health` often enough to stop the free web service sleeping.
Use the first one; the second is only a backup.

### An outside pinger (the one that works)

`.github/workflows/keep-warm.yml` is meant to call `/health` every 5 minutes, but
GitHub's scheduler did not keep to that. In its first 31 hours (2026-12-12 to 13)
it ran on schedule twice, instead of about 370 times (started by hand it works
fine). A free web service sleeps after 15 minutes, so that is no protection: a
request to `/health` took 37 seconds on the second day.

A monitoring service does the same job on a schedule it actually keeps. Either of
these is free, and you create the account yourself:

- **cron-job.org**: free, and a job can run every minute. Create a cron job with
  the URL `https://devforge-u4t8.onrender.com/health`, a schedule of every 5
  minutes, and the default `GET` method. A failed run (anything but a 2xx answer)
  is shown in its history.
- **UptimeRobot**: its free plan checks every 5 minutes. Add a monitor of type
  **HTTP(s)** with the same URL and a 5 minute interval. It also emails you when
  the service is down, which is a useful extra. Read its terms before using it for
  anything but a personal project; the free plan has been described as
  non-commercial.

Whichever you choose:

- **Always use `/health`, never `/ready`.** `/health` does not touch the database,
  so Neon can still go idle and save its compute hours. `/ready` would keep it
  awake all day.
- **Check that it works.** The pinger's own page shows each check and how long the
  answer took. Then open the live site after a quiet half hour: it should answer
  in about a second, not a minute. (Render's log is no help here, because Render
  calls `/health` itself every 5 seconds.)
- **Keep the GitHub workflow or delete it, either is fine.** Once the pinger
  works, the workflow is only a second, unreliable caller.

### Things to know either way

- A service that never sleeps uses about 744 of the 750 free hours in a 31-day
  month, so one always-on free service fits. If the hours run out, Render
  suspends free services until the next month, which would take the demo down.
  Render's own guidance discourages keeping free services awake artificially;
  stop the pinger (and delete the workflow) if you would rather accept the
  one-minute wake-up.
- GitHub turns scheduled workflows off after 60 days without any repository
  activity. Re-enable it from the Actions tab.

## Try the demo (throwaway accounts)

With `DEMO_ENABLED=true`, `POST /api/demo/sessions` makes a made-up account with a
filled-in workspace (a fictional team, one project, a dozen work items) and signs
it in. The "Try the demo" buttons on the landing page and the sign-in page call it.

**It is off until you switch it on.** In the Render dashboard open the `devforge`
service, **Environment**, add `DEMO_ENABLED` with the value `true` and save
(Render redeploys). It is deliberately not in `render.yaml`, so that the switch is
the dashboard's alone: remove the variable and redeploy to turn the demo off
again. While it is off the buttons show "The demo is switched off right now".

Each start writes one line to the service's **Logs**: "The demo is on.", or that it is
off and why. If there is no new line after you saved, the service was not redeployed.

Because anyone can call it, it is bounded in four ways:

- **Per address:** 5 demos an hour from one address. This counter lives in memory
  and starts again from zero when the free instance restarts.
- **Per hour, overall:** at most 30 demos in any hour, counted in the database,
  so it holds across restarts. The visitor sees a "try again in a few minutes"
  message.
- **Alive at once:** at most 60 demos at a time. Past that the answer is
  "the demo is full".
- **A day:** every demo account expires after 24 hours. Free hosting has no
  scheduler, so the next demo that starts sweeps up to 40 expired ones, deleting
  their workspaces and everything in them. Only accounts marked as demo accounts
  (`User.demoExpiresAt` is set) can be swept; a real account never is, and neither
  is a workspace that a real person has joined.

The demo accounts use the reserved domain `demo.devforge.test` and a password
nobody knows, so no one can sign in to one except through the demo button. Each
demo is a few dozen rows, so even the full 60 are a tiny part of the free 1 GB.

## Connecting a GitHub repository

DevForge can record a repository's pushes and link each commit to the work items its
message names (`fix the coupon (CR-42)`). Pull requests show on the items named in their
title, branch or description, with their state. GitHub reports both through a webhook, which
is free. An ADMIN or OWNER sets it up:

1. In DevForge, open **GitHub** in the sidebar and connect the repository by its
   `owner/name` or its address.
2. The next window shows a payload URL and a secret. Treat the secret like a password:
   whoever has it can report commits.
3. On GitHub: the repository's **Settings**, **Webhooks**, **Add webhook**.
   - Payload URL: as shown.
   - Content type: **application/json**. The other choice is refused.
   - Secret: as shown.
   - Events: **Let me select individual events**, then **Pushes** and **Pull requests**. With
     pushes alone everything but pull requests works.
4. GitHub sends a `ping` at once. A green tick under **Recent Deliveries** means the
   address, the secret and the repository all match, and DevForge says when it last
   heard from GitHub.

Good to know:

- **A sleeping service misses pushes.** GitHub waits 10 seconds for an answer and does
  not try again by itself. So DevForge asks GitHub for missed commits every time it
  starts, and when someone presses **Get missed commits** on the GitHub screen.
  - It needs no key, so it works for **public repositories** only. For a private one, use
    **Redeliver** under **Recent Deliveries**; receiving the same push twice is harmless.
  - It reads the default branch, and commits made after the repository was connected.
    Those on another branch come once they are merged.
  - GitHub answers 60 such requests an hour per address. On shared hosting others use the
    same address, so it can say to try again later.
- **Pull requests are not fetched afterwards yet.** One whose report was missed is brought
  up to date by the next thing that happens to it on GitHub, or by **Redeliver**.
- A pull request never moves an item, because anybody can open one on a public
  repository. Its commits do once they are on the default branch, where that is switched on.
- The secrets are worked out from `JWT_ACCESS_TOKEN_SECRET` and are not stored. If that
  value changes, every webhook needs its new secret entered on GitHub.
- One delivery can be up to 2 MB, which is a very large push, and one address can send
  30 a minute.
- **A secret cannot be changed for one repository yet.** Someone who has seen it, such
  as an admin who has since left, can keep reporting commits until
  `JWT_ACCESS_TOKEN_SECRET` changes, which also changes every other secret. Only a
  repository without commits can be removed, and it gets a new secret when it is
  connected again.
- Demo accounts cannot get a secret.

## Writing migrations that are safe to deploy

During a deploy the new version starts, runs its migrations, and only then does
Render stop the old one, about a minute later. For that minute the old code runs
against the new schema. So a migration must work with the code that is already
running:

- Add tables, columns (nullable or with a default) and indexes first.
- Remove or rename a column in a later release, after no running code uses it.
- A failed migration stops the new version from starting; it does not undo the
  part that ran. Keep each migration small.

## What is deliberately not here yet

- **No custom domain or email.** The service is on a `.onrender.com` address.
- **No staging environment or approval step.** Stage 4 of the CI/CD plan.
- **The refresh token is still held in the browser's JavaScript.** An httpOnly
  cookie is planned and needs this same-origin setup, which now exists.
