# Security policy

DevForge is a personal learning and portfolio project, maintained by one
person. It still handles passwords and sign-in tokens, so security reports are
taken seriously.

## Reporting a vulnerability

Please report it privately, not in a public issue or pull request:

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability**.
3. Describe what you found, the steps to reproduce it, and what an attacker
   could do with it.

I will reply within about a week. This is a one-person project, so there is no
service-level agreement and no bug bounty. A confirmed problem is fixed in
`main`, and you are credited in the fix unless you prefer not to be.

If the Security tab does not offer private reporting, open a public issue that
says only that you have a security report and give no details. I will then
arrange a private channel.

## What is covered

- The code in this repository.
- The live demo at <https://devforge-u4t8.onrender.com>, within reason. Please do
  not run load tests, scans that flood it, or anything that could take down a
  free-tier service, and do not read or change other people's data. Anyone can
  register on the demo, so use accounts you created yourself.

Only the latest commit on `main` is supported. There are no release branches.

## What the project does today

Stated so you can judge the surface, not as a guarantee:

- Passwords are hashed with Argon2.
- Sign-in uses short-lived access tokens (JWT) with refresh tokens.
- Every request is checked against the caller's role in the workspace
  (`OWNER`, `ADMIN`, `DEVELOPER`, `VIEWER`).
- The API sets security headers with `@fastify/helmet` and rate-limits requests
  with `@fastify/rate-limit`.
- CI runs the typecheck, the tests (including ones against a real PostgreSQL)
  and the builds on every pull request, and `main` is protected.

Not there yet: email verification, password reset, two-factor sign-in, and a
workspace audit log. Reports about missing features are welcome as normal issues;
reports about flaws in what exists are what this policy is for.

## Secrets

No real credential belongs in this repository. `.env.example` holds local
development values only. The production database connection string is set by
hand in the hosting dashboard. If you find a secret in the history, report it
privately as above.
