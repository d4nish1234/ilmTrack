# Monitoring ilmTrack

How to tell whether ilmTrack is working, what to do when it isn't, and how
to set up the alerts from scratch: in this Google Cloud project, or in a new
one if ilmTrack ever moves.

## The health check

```
GET https://us-central1-<project-id>.cloudfunctions.net/health
```

For production today that is
`https://us-central1-ilmtrack-f6c8c.cloudfunctions.net/health`.

```json
{
  "status": "ok",
  "checks": { "database": "ok", "email": "ok", "push": "ok", "jobs": "ok" },
  "checkedAt": "2026-12-14T15:00:00.000Z"
}
```

- Each part is `ok`, `warn` or `fail` (`unknown` only when the database
  can't be read). `status` is the worst of them.
- **HTTP 503** when `status` is `fail`, **200** otherwise.
- It is public and shows levels only: no counts, no error text, no ids. The
  numbers behind it are in Firestore (`system/email`, `system/push`,
  `system/jobs`), which only the Cloud Functions and the ilmTrack Admin
  console can read, and in the function logs. ilmTrack Admin's **Health**
  page (super-admins) shows them.
- It is cheap however often it is called. The answer is worked out at most
  once a minute and served from memory in between. Resend is asked about the
  key at most every 10 minutes. The function runs on one instance at most.

The rules are in `functions/src/healthCore.ts`, and the recording in
`functions/src/systemStatus.ts`.

## What fail and warn mean, and what to do

A **fail** means something is broken now. A **warn** means it still works but
needs attention soon.

### Email (Resend)

| Fail when | Usually means | What to do |
| --- | --- | --- |
| Resend rejects the key | Revoked, deleted or mistyped | New key in Resend, then `firebase functions:secrets:set RESEND_API_KEY` and `firebase deploy --only functions` |
| No key at all | The secret is missing | Same as above |
| The sending domain isn't verified | DNS records changed or expired | Fix the records shown in Resend → Domains |
| 100 sent today | Free plan's daily limit | Wait for midnight UTC, or upgrade. Emails until then are lost, not queued |
| 3,000 sent this month | Free plan's monthly limit | Upgrade the plan |
| 3 failed sends in a row (in the last 24h) | Anything else: a Resend outage, a new error | Read the function logs; check status.resend.com |

**Warn:** 80 sent today, 2,400 this month, or any failed send in the last
24 hours. A mistyped parent address is not counted, and is logged as a
warning, so the error-log alert below doesn't email about it either.

**Locally**, the emulator has no Resend key on purpose, so email shows `ok`
there, never `fail`.

A key error clears as soon as the health check sees the new key working; it
doesn't wait for the next email.

### Push notifications (Expo)

| Fail when | Usually means | What to do |
| --- | --- | --- |
| Expo refused the last 3 homework sends outright (in the last 24h) | Expo outage, or a problem with the Expo project | status.expo.dev, then the logs |
| Apple or Google refused the latest send with `InvalidCredentials` or `DeveloperError` | Push credentials expired or were revoked (the APNs key, or the FCM key), or the Expo project is misconfigured | Renew the credentials in Expo (expo.dev → project → Credentials), then send a test homework |

**Warn:** one refused send in the last 24 hours, or more than half the phones
in the latest send refused by Expo or not delivered by Apple / Google (usually
parents who deleted the app).

Delivery comes back from Apple and Google as "receipts" about 15 minutes after
a send. The health check fetches them once, at its next refresh after that,
for the latest homework send only (a newer send replaces the one waiting).

### Scheduled job (closing finished shifts, every 5 minutes)

| Fail when | Usually means | What to do |
| --- | --- | --- |
| No successful run in 60 minutes | The job is crashing, or Cloud Scheduler stopped it | The job's logs; redeploy functions |

**Warn:** no run in 15 minutes, or never run (right after a first deploy).

### Database and the endpoint itself

| Fail when | Usually means | What to do |
| --- | --- | --- |
| Health can't read Firestore | Google outage | status.firebase.google.com; usually wait |
| No answer, or 404/500 | Functions down: a broken deploy, **billing disabled** (expired card), an outage | Firebase console → billing first, then redeploy |

### What the health check doesn't see

- Errors inside other functions: the error-log alert below covers those.
- App crashes on phones: that would need a crash reporter.
- Logic bugs that don't throw: only tests catch those.

## Setting up monitoring

One script sets everything up, and running it again is safe: it finds each
item by name and updates it, so it never makes a second copy. Nothing here uses
Resend: Google sends the alert emails itself. At this size it costs nothing:
uptime checks have a free allowance of 1 million runs a month and these use
about 52,000, and alerts built on uptime checks aren't charged.

### 0. A new project first (skip for the current one)

If ilmTrack moves to another Google Cloud / Firebase project, do these first:

1. Point the CLI at it: update `.firebaserc`, or pass `--project <id>`.
2. Upgrade the Firebase project to the Blaze plan (Cloud Functions need it).
3. Set the Resend key as a secret in the new project:
   `firebase functions:secrets:set RESEND_API_KEY`.
4. Copy `functions/.env` (`RESEND_FROM_EMAIL`, `ADMIN_EMAIL`).
5. Deploy: `firebase deploy --only firestore:rules,firestore:indexes,functions`.
6. Open the health URL with the new project id. Expect `jobs: warn` for the
   first 5 minutes, until the shift job has run once.
7. ilmTrack Admin needs no change for health: its health page builds the URL
   from `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, which you update anyway.

Then carry on below.

### 1. Run the setup script

You need `gcloud` signed in (`gcloud auth login`) as an Owner of the project,
or someone with the Monitoring Editor and Logs Configuration Writer roles.
From the repo root:

```bash
# See what it would do; changes nothing
npm run monitoring:setup -- --project <project-id> --email <your address> --dry-run

# Set it up
npm run monitoring:setup -- --project <project-id> --email <your address>
```

If `gcloud` isn't on your PATH, put `GCLOUD=/path/to/gcloud` in front. The
email address is only sent to Google; it's never saved in the repo.

To change a setting (for example how often fail emails repeat), edit
`scripts/setup-monitoring.mjs` and run it again.

### 2. What it sets up

**Turns on** the Monitoring, Logging and Billing Budgets APIs if they're off.

**An email channel**, `ilmTrack alerts email`, for the address you gave. To
also get alerts as phone pushes, install the Google Cloud app and add it in
Monitoring → Alerting → Edit notification channels → Mobile Devices (the
script can't do this part).

**Two uptime checks** on `https://us-central1-<project-id>.cloudfunctions.net/health`,
every 5 minutes from 3 US regions:

| | `ilmTrack health - fail` | `ilmTrack health - warn` |
| --- | --- | --- |
| Passes when | the status is 2xx | the body doesn't contain `"warn"`; 2xx and 503 both accepted |

The fail check fails on the 503. The warn check fails when any part says
`warn`, and accepts 503 so a fail on its own doesn't also send a warn email (it
still will if another part is at warn at the same time).

**Three alerts**, all to the email channel:

| Alert | Fires when | Emails you |
| --- | --- | --- |
| `ilmTrack health - fail` | the fail check fails for 5 minutes | when it starts, every **4 hours** while it lasts, and when it's over |
| `ilmTrack health - warn` | the warn check fails for 10 minutes | when it starts, every **24 hours** while it lasts, and when it's over |
| `ilmTrack function errors` | any function logs an error | at most once every **4 hours**; closes itself after a day |

The function errors alert uses this Logs Explorer query, which is also how you
find the error it's telling you about:

```
resource.type="cloud_run_revision"
severity>=ERROR
NOT (resource.labels.service_name="health" AND log_id("run.googleapis.com/requests"))
```

The last line leaves out the health endpoint's own 503 responses (Cloud Run
logs every 5xx at ERROR), since the fail alert already covers those.

**A chart metric**, `email_daily_used`, built from the count Resend reports on
every send. View it in Monitoring → Metrics explorer: search for
`logging/user/email_daily_used`, aggregator **max**. It has no alert on
purpose: the warn check already covers 80 a day, and alerts on log-based
metrics may be charged from 2027.

**A budget**, `ilmTrack monthly budget`, on the project's billing account:
`--budget` a month (default 5, in the billing account's currency). It emails
the same channel when the month's spend passes 50%, 90% and 100%, and when
Google forecasts it will reach 100%. It's only an alert: nothing is switched
off when it's passed. Setting it needs Billing Account Costs Manager (or
Administrator) on the billing account; the project's Owner usually has it.
Budget emails can arrive a day or so after the spend, since billing data
lags. At today's use (well inside Firestore's free daily allowance) it
should stay at nothing.

### 3. Check that it works

- Open the health URL: expect `"status":"ok"`.
- In Monitoring → Uptime checks, both checks should be green within 5 minutes.
- To test an alert: in Monitoring → Uptime checks, edit `ilmTrack health -
  warn` so it checks for `"ok"` instead of `"warn"`. It fails at once, and
  the warn email arrives after about 10 minutes. Then run the setup script
  again, which puts the check back.
