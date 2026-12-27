# The Pilot's Supabase project

This directory holds the local stack's configuration (`config.toml`, read by `pnpm db:start`) and the age recipient the Pilot's backups are encrypted to (`pilot-backup.pub`). This file is the operator's runbook for the **Pilot** — the hosted environment on the one Supabase project, `waste-pilot` — and its sections are the procedures an operator follows by hand: the database's, from *The database door* to *Adoption*, and Auth's, *A Company's administrator: the invitation e-mail*, *A forgotten password* and *A tester's User Account and Login*. The infrastructure unit is always written the Supabase project here: a bare Project is the domain's (`CONTEXT.md`).

## The database door

Every owner-level action on the Pilot's database goes through one workflow, `.github/workflows/pilot-database.yml` (Issue #152, decided in #133). Nothing else holds the owner's connection string: not a developer's machine, not the Supabase CLI, not an MCP session. The workflow runs one fixed operation per run, and every operation's job runs under the `pilot` environment, which admits `main` alone. Since 2026-10-28 (ADR-0011) the `release` runs **by itself** once CI has passed on a commit pushed to `main`, releasing exactly that commit with `deploy_api` on and `run_seed` off; every operation, `release` included, can still be dispatched by hand on `main`.

**No approval gate.** The owner removed the `pilot` environment's required reviewer on 2026-10-28, superseding the approval gate decided in #133 and built in #152. Every operation — `release`, `restore`, `reset-to-seed`, `grant-logins`, `grant-operator`, `recover-logins`, `redrive` — runs without approval the moment it is triggered. What protects the Pilot now is in the jobs: CI green on the exact commit released, the journal check before anything is written, an encrypted backup before every migration (and before every restore and reset), the fingerprint check after, the write barrier around a restore or a reset, and the live proof of the deployed build. Anyone who can push to `main` or dispatch the workflow acts on the Pilot.

| Operation | What it does | Inputs |
|---|---|---|
| `check` | Journal check, the fingerprint against the committed file (once nothing is pending) and the service roles' LOGIN state. Writes nothing. | — |
| `release` | A Pilot release: the steps below. Runs by itself after CI on every push to `main`. | `run_seed` (default off), `deploy_api` (default on) |
| `reset-to-seed` | The demo company swept and written back as the seed says, inside the write barrier, after a safety backup. | `services_suspended` |
| `grant-logins` | LOGIN for exactly `wms_api` and `wms_worker` with the environment's app-role passwords. | — |
| `grant-operator` | The User Account with the given address marked a Platform Operator (ADR-0015), who adds Companies in Settings › Company & projects; or the mark taken away. The account must have signed in once. | `operator_email`, `operator_withdraw` |
| `restore` | A named run's backup restored inside the write barrier. | `source_run_id`, `services_suspended` |
| `recover-logins` | The LOGIN states a restore or reset recorded, put back after it failed or was cancelled. | `source_run_id` |
| `redrive` | Every job on the worker's dead-letter queue, `outbox.dead`, put back on the queue it failed on. | — |

No input is SQL, a shell command or a path; a run id is validated before any step uses it. To dispatch: Actions › Pilot database › Run workflow, branch `main`, choose the operation; the job starts without asking. From a terminal: `gh workflow run pilot-database.yml --ref main -f operation=check`.

### What the environment holds

- **Environment `pilot`**: deployment branch `main` only; **no required reviewer** (removed by the owner on 2026-10-28, ADR-0011); no wait timer. Restoring a reviewer would make every automatic release wait on one again.
- **Secrets** (environment): `PILOT_DATABASE_ADMIN_URL` — the `postgres` role's Session pooler string from the dashboard's Connect dialog (host copied, never derived; user `postgres.<ref>`, port 5432, the password percent-encoded, `?sslmode=require`); `PILOT_BACKUP_AGE_KEY` — the age identity whose recipient is `pilot-backup.pub`; `PILOT_DATABASE_URL` and `PILOT_WORKER_DATABASE_URL` — the app roles' session-pooler URLs, the ones the Pilot's Suga service runs with (#149, `apps/pilot/README.md`).
- **Variable** (repository): `PILOT_API_URL`, the API's public origin on Suga, read by `release` to prove a deployment live.
- **Constants** (in the workflow, reviewed with it): the Supabase project ref, the pooler host and the deploy branch `pilot`. Every script holds the secret URL to the ref before it connects, so a secret pasted from another Supabase project is refused by name.
- **The token**: the workflow's own is read-only but for the `release` job, which has `contents: write` so its deploy step can move the `pilot` branch. If `pilot` is protected by a ruleset, the workflow needs a bypass on it (or a deploy key), the owner's to grant.

A secret reaches only the step that needs it, as that step's environment; it is never printed, written to an artifact or put on a command line (`pg_dump` and `psql` read libpq's environment). A pull request or a fork never sees any of it: the workflow runs on dispatch from `main` or after CI's run on a push to `main` of this repository — the `resolve` job refuses a CI run of a pull request, a fork or any other branch — and the environment admits `main` alone.

## A release

A Pilot release is one `release` run, and the Pilot image — the API and the worker in one container (ADR-0008) — is released through it, never by a push to `pilot` by hand. Every merge to `main` starts one: CI's run on the push finishes with success, and the workflow's `workflow_run` trigger releases **that run's commit** (`head_sha`), never a newer `main`, with `deploy_api` on and `run_seed` off. A failed or cancelled CI run releases nothing, and neither does a change CI skips (`docs/` or `*.md` alone). Dispatching `release` by hand releases `main`'s tip with the inputs chosen.

0. **Order** — a `resolve` job without secrets decides the commit and the settings, refuses a commit not on `main`, and reads `apps/pilot/release.json` on `pilot`: when it names a newer commit that already carries this one (two merges whose CI finished out of order), the release is **skipped** with a notice saying so, and the `release` job does not run. The workflow's concurrency runs one operation at a time and never cancels a running one; GitHub keeps one waiting run per group, so a third run arriving while one runs and one waits replaces the waiting one, which shows as cancelled — harmless between automatic releases, since the later commit carries the earlier.
1. **main** — the job refuses any other ref (and the environment admits only `main`), and checks out the released commit.
2. **CI's proof** (with `deploy_api`) — the commit's `Install, typecheck, lint, test, build` and `Build pilot image` check runs completed with success, read under the job's token, else the release stops before anything is written. There is no image to resolve: Suga builds `apps/pilot/Dockerfile` from the `pilot` branch, and step 8 puts this commit's tree on that branch, so the code deployed is the released commit by construction. A commit CI never ran on — one that changed only `docs/` or `*.md` — is refused; release a commit CI ran on.
3. **Journal check** — the Pilot's migration journal against `main`'s migrations (below). A refusal stops the release before anything is written.
4. **Backup** — every release, code-only ones too: the encrypted backup below, uploaded as `pilot-backup-<run>-<attempt>`. Any failure stops the release here.
5. **Migrate** — `pnpm db:migrate`: every pending migration in one transaction, behind the journal check under the migration lock. None pending is fine.
6. **Seed** (with `run_seed`) — `pnpm db:seed`, idempotent. A reviewed seed change reaches the Pilot this way and no other.
7. **Journal check and fingerprint** — the journal again, and the complete fingerprint of the Pilot against the committed `packages/db/migrations/meta/_fingerprint.txt`; the log names every line that differs.
8. **Deploy** (with `deploy_api`) — one release commit written on the `pilot` branch through GitHub's git data API under the job's token: the released commit's tree plus `apps/pilot/release.json` naming it, with the branch's head and the released commit as parents (the released commit alone where the branch does not exist yet, or stands on that very commit). The branch is created where it does not exist, left alone where its head already has the release tree, and updated without force (its head is a parent, so the update is a fast-forward by construction). Suga sees the push, builds the image (18–26 s) and rolls it out (about 14 s of boot as downtime). The commit is not a deployment; the observations after it are. Because the branch moves only after steps 5–7, a code change that needs a migration can never go live before its migration. Nothing else moves `pilot`: a commit pushed to it by hand is built and served until the next release — dispatching the same commit again is enough — whose tree is main's whatever the branch held, since the trees decide, not the file.
9. **Proof** (with `deploy_api`) — for up to ten minutes, three consecutive observations ten seconds apart, each `GET /healthz` 200 naming the released commit in `build.commit` with a fresh clock that advances, and `GET /readyz` 200, both answering `Cache-Control: no-store`. The old build's answers while Suga builds and rolls out count as "not yet"; an old build, a failure, a stale clock or a non-ready answer starts the count again; on timeout the release fails naming the commit and the last thing it saw.

**A database-only release** is `release` with `deploy_api` off: steps 1 and 3–7, recorded as such in the run's summary, with the `pilot` branch left where it is and no URL read. It proves the schema, not that matching code is live: the first full release after one puts on `pilot` a commit whose database expectations match the schema already applied. The adoption run that applied 0010–0012 was one.

**Why a release commit and not a plain fast-forward.** Suga passes no commit id into its builds — its build arguments are values typed into the service's form — so the image cannot learn the commit from the host. The release file in the tree is what the Dockerfile writes into `build.json` when CI's `SOURCE_COMMIT` is absent, and `build.commit` on the Pilot names the released commit of `main`, never the release commit itself. `pilot`'s history is one release commit per release, each with the released `main` commit as a parent, so `git log --first-parent pilot` reads as the Pilot's release log.

### When a release fails

The run's summary and the failed step's log say where it stopped. An automatic release that fails turns its run red, as a dispatched one does, and GitHub mails the owner about the failed run as it does for any workflow; nothing holds the next merge back, whose release runs on top. Stopped at 0–4: nothing was written; fix the cause and merge or dispatch again. Stopped at 5: the migrator's one transaction rolled back, so the Pilot is as the journal check found it; a migration a disposable database took and the Pilot refused is environmental — see *Correcting a migration* in `packages/db/migrations/README.md`. Stopped at 7 or later: the migrations are applied; a fingerprint difference is a finding to read before anything else is released (it names the objects), and a failed deploy or proof leaves the Pilot's schema at the new migrations with the previous API running, which is why a migration has to stay compatible with the API it replaces until the next deploy lands. A release is safe to run again: an applied migration is not applied twice, and each attempt takes its own backup.

### A paused Supabase project

A Free Supabase project is paused after a week without activity. When a connection fails with the database unreachable, the scripts say so: the Free Supabase project may be paused; resume it in the dashboard (the paused Supabase project's Restore button) and re-run the workflow. Once the Pilot image runs on Suga its worker polls the database every thirty seconds; whether Supabase counts that as activity is unverified (#149's first week says), and the Restore button is the fallback.

## Backups

`packages/db/scripts/pilot-backup.sh` takes six plain-SQL dumps — `wms-schema.sql`, `wms-data.sql`, `drizzle-schema.sql`, `drizzle-data.sql`, `pgboss-schema.sql`, `pgboss-data.sql` (pg-boss's only where it exists: before migration 0011 there is none) — with the PostgreSQL client of `config.toml`'s `[db] major_version` from PGDG (it refuses another major, and a client older than the server), `--no-owner` with privileges kept. All six read one exported snapshot: a session holds a read-only transaction open for the whole backup and every `pg_dump` imports its snapshot, so the API and the worker keep running while a release backs up, and a transaction that spans `wms` and `pgboss` — the outbox relay stamps a row and enqueues its job in one — is in the backup whole or not at all. Beside them go `manifest.json` (the run, the commit, the UTC time, the server's and the client's versions, the database's identity, the schemas, the journal's rows, every dump's sha256) and `fingerprint.txt`, the database's fingerprint as it was dumped. The lot is tarred, encrypted with age to `pilot-backup.pub`, and uploaded as the run's only backup artifact, `pilot-backup-<run>-<attempt>`, kept 30 days; the plaintext never leaves the runner and is deleted on every exit. The private key lives in the owner's password manager and as `PILOT_BACKUP_AGE_KEY`, nowhere else.

CI rehearses the whole round trip on every run (`pnpm --filter @waste/db rehearse-restore`, then every suite against the restored database), so a change that would break a restore fails the merge.

**Storage is not backed up.** The drivers' photos and signatures live in the private `proofs` Storage bucket (O1 of #290), which no dump carries and the Free plan does not back up — accepted for the Pilot. A restore brings back every proof's row and its object key; an object lost since is answered as a null read URL (`GET /pickups/:id/proof-objects`), the same as one the nightly purge removed after `PROOF_RETENTION_DAYS` (`apps/pilot/README.md`). The bucket itself is made by `0018_proof_storage.sql`, and again by the API on every boot where it holds the key (`ensureProofBucket`, `apps/api/src/proof-bucket.ts`): a restore carries the journal that says the file ran, so a database restored into a project without the bucket gets it from the API's next start, private and with its limits.

## A restore

A restore replaces the Pilot's `wms`, `drizzle` and `pgboss` schemas with a backup's. It never touches `auth` or any other schema, nor a role or its password.

1. **Stop the Pilot's Suga service** (the API and the worker run in its one container), so nothing restarts into a half-restored database.
2. **Find the backup**: the id of the run that took it — a `release`, or an earlier `restore`'s safety backup — from the run's URL (`…/actions/runs/<id>`). Its artifact must not have expired.
3. **Dispatch** `restore` with `source_run_id` and `services_suspended` on, and approve it.

The job: checks the source run is a run of this workflow on `main`, dispatched by hand or an automatic release after CI (whose backups are restorable the same way); downloads its newest backup artifact, the download refusing one whose digest differs from the artifact store's (the package's checksum); takes a **safety backup** of the Pilot as it is, restorable later by this run's id — and stops on any failure but one: a database that has lost a schema a backup requires cannot be backed up whole, and the restore goes on without a safety backup, saying so; decrypts and verifies the backup — every file's sha256, the manifest's run and commit against the source run's, and its identity against this database; then the **write barrier**: refuses to close over a barrier already closed (while `wms_api` cannot log in, recording would record the closed state and a recovery from it would restore nothing: run `recover-logins` for the earlier run first), records `wms_api`'s and `wms_worker`'s LOGIN in `login-state.json` (no credential), stores it as the artifact `login-state-<run>-<attempt>` for 90 days, reads it back and checks its digest, and only then sets both roles NOLOGIN, ends their sessions and waits until none remain. One `psql` then drops the three schemas and restores the backup in a single transaction — the schemas, then the data — and any error rolls the whole of it back. The journal check and the backup's own fingerprint prove the result, only after every check do the recorded LOGIN states come back, and the run ends with the check's own report of the roles.

4. **Start the Suga service again**, and run `check`.

The restored database is at the backup's journal position; a `release` brings it forward to `main`'s migrations.

**If a restore fails or is cancelled after the barrier closed, `wms_api` and `wms_worker` stay NOLOGIN** — the API answers 503 rather than writing into a database mid-restore. Read the failed step, then run `recover-logins` with that run's id.

**A backup taken before migration 0112 cannot be restored once 0112 has applied.** 0112 dropped PowerSync's role, `wms_sync`, and such a backup's schema dump still grants it rights: psql stops at the first `GRANT … TO wms_sync`, the restore's one transaction rolls back and leaves the database as it was, and the barrier has closed, so the app roles stay NOLOGIN until `recover-logins` runs with that run's id. A database-only `release` (`deploy_api` off) dispatched once 0112 has applied takes a restorable backup at once, since every release backs up; the older backups age out of their 30 days.

**A backup taken before #585 restores, then fails its fingerprint check.** Since #585 the fingerprint records the public door's role, `wms_public`: its attributes with its LOGIN, and its two memberships in the owner. A backup's `fingerprint.txt` from before has none of those three lines, so the check against the backup's own fingerprint, in the step "Close the barrier, restore, check, and open it", prints exactly three `+ … wms_public …` lines and fails with the data already restored and the barrier still closed. Read them: when those three are the only difference, the restore is good, and `recover-logins` with that run's id opens the barrier; any other line is a real difference. Every release backs up with the new fingerprint, and the older backups age out of their 30 days.

## A reset to the seed

`reset-to-seed` takes the demo company, Kystbyen Renovation, back to what `pnpm db:seed` writes (Issue #142): every scheme, route, ticket, movement and invoice testers made goes, and the tenant is again configured and never run. No other company, no `auth` user, no role and no password is touched.

1. **Stop the Pilot's Suga service** (the API and the worker run in its one container).
2. **Dispatch** `reset-to-seed` with `services_suspended` on, and approve it.

The job refuses a Pilot behind `main`'s migrations (the seed is `main`'s: run `release` first) and checks the fingerprint; takes a **safety backup**, uploaded as `pilot-backup-<run>-<attempt>`, which `restore` takes back by this run's id; closes the **write barrier** exactly as a restore does; then, in one owner transaction, deletes every row of the demo company, children first and the ledgers with them, and writes the seed back, committing only when the seed finds nothing left to change and the route, ticket, invoice and scale-ticket counters are where a fresh seed leaves them. The journal check and the fingerprint follow, the recorded LOGIN states come back only after every check, and the run ends with the check's report of the roles. The run's summary lists what was swept, table by table.

**What stays.** The company's Organisation & Access is not swept: the company, its projects, service providers, roles and grants, and every User Account with its Project and Service Provider Access. So every Login stays bound, and a tester's account made in Users & Roles keeps its role and access through a reset; the seeded ones are put back to the seed's word (a moved access row, a system role's scope or grants), but a system role's name and description stay the tenant's.

**What goes with it.** A reset also clears the tenant's audit history (#291): the audit log is swept last, the sweep's own rows with it, and the trail begins again with the seed writing the tenant back; the summary says how many rows went. The tenant's unpublished outbox events are swept and never relayed. Jobs pg-boss already holds for the company stay on their queues: once the worker runs again, each meets a tenant without the rows it names and either does nothing or fails, is retried and ends failed, an outbox consumer's copy on `outbox.dead`. The summary counts both; those dead letters are not to be redriven.

3. **Start the Suga service again**, and run `check`.

**If a reset fails or is cancelled after the barrier closed, `wms_api` and `wms_worker` stay NOLOGIN**: run `recover-logins` with that run's id. The sweep and the seed are one transaction, so a failure there leaves the tenant as it was. The seed itself refuses when a kept row stands where a seeded one must go back — the primary administrator moved to another account, a custom role or project named like a seeded one — and names the constraint: recover the logins, put that row right in the application, and reset again.

## recover-logins

`recover-logins` takes the id of the restore (or reset) run that closed the barrier. It checks the run is a run of this workflow on `main`, downloads its newest login record, checks the record's shape, operation, run, commit and database, re-reads the roles, and restores only what the barrier took: a role recorded LOGIN that cannot log in now gets it back, a role already as recorded is left alone, and a role that can log in now but was recorded NOLOGIN is **refused**, since somebody changed it since and the record no longer says what is right. It reports the final state and never a credential.

**Break-glass, outside normal operation**: when the record has expired (after 90 days) or is lost and the roles are still NOLOGIN, `recover-logins` refuses. Run `check` first: it names each role's state. When you are sure no restore or reset is still running and the database is in the state you intend, run `grant-logins`, which gives both app roles LOGIN with the passwords the `pilot` environment holds — the ones the Suga service runs with — and nothing else.

## grant-logins and rotation

`grant-logins` reads `PILOT_DATABASE_ADMIN_URL`, `PILOT_DATABASE_URL` and `PILOT_WORKER_DATABASE_URL`, holds each to the Pilot's pooler host, port 5432, the `postgres` database and its own user (`postgres.<ref>`, `wms_api.<ref>`, `wms_worker.<ref>`), masks every password in the log before anything runs, and grants LOGIN to exactly the two roles. It accepts no role name and no SQL.

- **The owner's password** (`postgres`): reset it in the dashboard (Database › Settings) whenever the connection string has been seen anywhere but the `pilot` environment and the password manager; copy the Session pooler string from the Connect dialog, percent-encode the password, add `?sslmode=require`, and replace `PILOT_DATABASE_ADMIN_URL` and the password manager's copy. The pooler may answer 28P01 for about a minute after a reset. A reset does not touch the app roles' logins.
- **The app roles' passwords**: generate new ones; store the new URLs as `PILOT_DATABASE_URL` and `PILOT_WORKER_DATABASE_URL` and in the Suga service's environment; run `grant-logins`; redeploy the service so it reads them; confirm `/readyz` answers with each least-privileged role; then delete any old copy.

## A redrive

An outbox consumer's job that fails past its retries is copied to the worker's dead-letter queue, `outbox.dead`, with its data and the queue it failed on; the worker's `/readyz` counts those waiting as `deadLetters`. Nothing works that queue. Once the cause is fixed **and released**, `redrive` puts every dead letter back: each is re-created as a fresh job on the queue it failed on, under that queue's retry policy as it stands, and the worker runs it.

The job checks the journal first and refuses while a migration is pending, since the fix the jobs wait for is then not live. It takes no input: no queue, no job id, no filter. It says how many dead letters the queue held, from which queues, and how many it moved. A job that fails again is dead-lettered again, so a redrive loses nothing; run it again after the next fix. A dead letter whose queue no longer exists stays where it is and is counted in the summary. The Suga service stays running: the worker is what works the redriven jobs.

## Adoption

The hand actions that brought the Pilot behind this door are Issue #152's slice 3: rotate the owner's password, create the `pilot` environment and its secrets, commit the age recipient, run `check`, then `release` with `deploy_api` and `run_seed` off to apply 0010–0012, and delete every local copy of an owner or app-role credential.

## A Company's administrator: the invitation e-mail

A Platform Operator adds a Company in Settings › Company & projects with its administrator's name and address (ADR-0015). Since ADR-0017 the API then asks Auth to invite that address: Auth makes the Login, without a password, and mails an invitation whose link opens the office app's `/invitation` page. The person chooses a password of at least 8 characters there and lands in their new Company. The access token hook binds the Login to the administrator's User Account when the link is verified.

On the company's page, under Company information, the administrator reads Invited until they have signed in, and two actions stand beside it:

- **Send invitation again** mails a new invitation.
- **Copy invitation link** makes the link without mailing anything, for the operator to hand over on a channel the two already share. It is the way in whenever mail is not set up or did not arrive.

A link works once, for a day at most, and a newer invitation or link ends the one before it. When the mail could not be sent the Company is still added: the screen says why and opens the company's information, where the link is.

**An address that already has a Login** gets no invitation, and its password is not touched: the screen says so, and its holder signs in at `/login` with the password they have. If that Login is already bound to another Company's account it cannot open the new one (one Login is one account); use an address that has none.

### What the Owner sets, once

Nothing here is in the repository's hands: the key is the Suga service's, and the rest are the Supabase project's settings in the dashboard. No password or key is written into an issue, a commit or a message.

1. **The API's key.** `SUPABASE_SERVICE_ROLE_KEY` in the Suga service's environment (`apps/pilot/README.md`): the project's secret key, from Project Settings › API Keys. Without it Companies are added as before, nothing is mailed, and both actions answer that the deployment holds no key.
2. **Custom SMTP**, at Authentication › Emails › SMTP Settings. The built-in mailer reaches only the Supabase organisation's Team, two messages an hour, so it cannot carry an invitation. Any SMTP service will do, and changing it later needs no release:
   - **Gmail, for now** (no domain needed, about 500 messages a day): in the Google account, turn on 2-Step Verification, then make an app password at `https://myaccount.google.com/apppasswords`. In the dashboard: sender e-mail the Gmail address, sender name `Waste`, host `smtp.gmail.com`, port `465`, username the Gmail address, password the 16-character app password, typed without its spaces.
   - **Resend, once a domain is verified there** (100 messages a day on its free plan): host `smtp.resend.com`, port `465`, username `resend`, password a Resend API key, sender an address at the verified domain. Without a verified domain Resend delivers only to the account's own address.
3. **The Site URL**, at Authentication › URL Configuration: the office app's public address, without a trailing slash. The mail's link is built from it. No redirect URL is added for invitations: the link opens the app's own page, and nothing redirects through Auth.
4. **The invitation's template**, at Authentication › Emails › Templates › Invite user: the subject `You have been invited to Waste` and the body of `supabase/templates/invitation.html`. Its link is `{{ .SiteURL }}/invitation#token_hash={{ .TokenHash }}`. Do not use Auth's default `{{ .ConfirmationURL }}`: the first GET spends it, and a mail scanner makes that GET before the person does. The mail's two pictures are served by the office app (`apps/web/public/email/`), so paste the template once the release that carries them is live, or the mail arrives without them.
5. **How long a link lasts**, at Authentication › Sign In / Providers › Email › Email OTP Expiration: `86400` seconds, a day. The default is an hour.
6. **The sending rate**, at Authentication › Rate Limits: with custom SMTP it starts at 30 messages an hour, which is more than enough.

To check it: add a Company with an address you read, or press Send invitation again on one, and open the mail. If none arrives, the screen's sentence is Auth's own; Copy invitation link works regardless of mail.

## A forgotten password

A person who forgot their password presses **Forgot password?** on `/login` and enters their address (ADR-0018). Auth mails a link that opens the office app's `/reset-password` page, where they choose a new password of at least 8 characters and are signed in. The link works once, for as long as an invitation's, and a newer one ends it. The same password signs a driver in to the Driver App, since it is the same Login.

The page says the same whether the address has a Login or not. It says so only when the request itself failed: Auth did not answer, the mail could not be sent, or too many were asked for. Auth sends one mail a minute to an address at most, and every mail of Auth's shares the hourly limit above.

It uses the invitation's settings (custom SMTP, the Site URL, the link's lifetime) and one more, which the Owner sets once:

- **The reset's template**, at Authentication › Emails › Templates › Reset password: the subject `Reset your password` and the body of `supabase/templates/recovery.html`. Its link is `{{ .SiteURL }}/reset-password#token_hash={{ .TokenHash }}`, never Auth's default `{{ .ConfirmationURL }}`, for the invitation's reason. Paste it once the release that carries `/reset-password` is live: before that the link opens a page that does not exist.

To check it: ask for a link for an address you read, open the mail and choose a password.

The Owner can still set a password by hand where mail is not the way, a mailbox the person no longer reads for one: the Auth Admin API's `updateUserById` — `PUT https://<ref>.supabase.co/auth/v1/admin/users/<User UID>` with `{"password": "…"}`, under the project's secret key (Project Settings › API Keys) as `apikey` — run by the Owner in their own terminal, the key read in from the password manager and never written down.

## A tester's User Account and Login

A Login here is Supabase Auth's: the identity a person signs in with, bound to exactly one User Account (`CONTEXT.md`) — not a database role's LOGIN, which `grant-logins` is about. A tester gets in by a small procedure run by hand (Issue #150, decided in #129). Nothing is mailed at any step of it; a new Company's administrator is the one person invited by e-mail, above.

1. **Invite.** A Company Administrator opens Settings › Users & roles and adds the tester: the full name, the address, a role, and the access — every project, selected projects, or a service provider. That is `POST /users` (Issue #163): it writes the tester's User Account, an Invitation — status `invited`, and the Users tab lists it so — until a Login is bound to it. The address is an identifier and nothing more: it is what the access token hook matches on. An address the company already has, or a field the API refuses, is shown in the API's own sentence and the dialog stays open.
2. **Create the Login.** The Supabase organisation's Owner opens the Pilot's Supabase project at Authentication › Users › Add user › **Create new user**, enters the same address, leaves **Auto confirm user** on, and sets a temporary password of at least 8 characters.
3. **Hand it over** out of band — in person, or on a channel the two already share — never in an issue, a pull request, a commit or a message anyone else reads.
4. **First sign-in.** The tester signs in at `/login`. The hook binds the Login to the one open Invitation carrying the address, and the web lands them by `GET /me`: the office on `/operate`, a provider's account on its workspace. A driver signs in on the phone app: the web refuses them.
5. **A password of their own, at once**: the account menu at the foot of the sidebar › Change password. The web verifies the temporary password by signing in with it, then sets the new one.

**The minimum length.** `config.toml` records `minimum_password_length = 8`; on the Pilot the Owner sets the same in the dashboard, at Authentication › Sign In / Providers › Email, before the first Login is created. In the same panel, **Require current password when updating** stays off. Change password proves the current password by signing in with it, then sends the new one alone, which that setting would refuse without `current_password`.

**A forgotten password** is chosen again by the person, by mail: *A forgotten password*, above.

**Deactivation** is the row's Deactivate in Settings › Users & roles (`POST /users/:id/deactivate`), asked about once before it is sent. It takes hold on the Login's next token, which the hook refuses with "This account is deactivated", and on the API's next request, which refuses the account with the problem type `urn:waste:problem:no-active-account`: the web ends the session and `/login` shows the sentence. The Login itself is not touched, and the row's Reactivate (`POST /users/:id/reactivate`) restores the account. The primary administrator cannot be deactivated, and the API says so in its own sentence. A permission refusal is a different thing: it leaves the session alone.

**Nobody joins the Team.** The Supabase organisation's Team is dashboard access to the infrastructure, and no tester is added to it — not even to receive the built-in mailer's messages, which reach only Team members, two an hour (#120). The built-in mailer is part of no procedure here; an invitation goes through the custom SMTP above.

**Gate B.** Automated invitation delivery is built for a new Company's administrator alone (ADR-0017, above). For an account added in Settings › Users & roles it is not: until then this procedure is how a tester gets in.
