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

Everything below is in the Google Cloud console for the project
(console.cloud.google.com, pick the project at the top). Nothing here uses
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

### 1. Where alerts go

Monitoring → Alerting → **Edit notification channels** → Email → **Add new**:
your email address. Optionally install the Google Cloud app on your phone and
add it under **Mobile Devices** for push alerts.

### 2. Two uptime checks

Monitoring → Uptime checks → **Create uptime check**, twice:

| Setting | `ilmTrack health - fail` | `ilmTrack health - warn` |
| --- | --- | --- |
| Protocol / Resource type | HTTPS / URL | HTTPS / URL |
| Hostname | `us-central1-<project-id>.cloudfunctions.net` | same |
| Path | `/health` | same |
| Check frequency | 5 minutes | 5 minutes |
| Response validation | (default: 2xx is a pass) | Content matching on, **Does not contain** `"warn"`; accepted status codes **2xx and 503** |

The fail check fails on the 503. The warn check fails when any part says
`warn`, and accepts 503 so a fail on its own doesn't also send a warn email (it
still will if another part is at warn at the same time).

### 3. An alert for each

When each uptime check is created, the console offers to create its alert
policy. Accept, choose the email channel, then edit the policy:

| Setting | fail alert | warn alert |
| --- | --- | --- |
| Condition | the check fails (default) | the check fails (default) |
| Retest window / duration | 5 minutes | 10 minutes |
| **Repeat notifications** | every **4 hours** while open | every **24 hours** while open |
| Notify on incident closure | yes | yes |

So a fail emails you when it starts, every 4 hours while it lasts, and once
when it's over. A warn emails at most once a day.

### 4. Errors from any function

Logging → Logs Explorer, query:

```
resource.type="cloud_run_revision"
severity>=ERROR
```

**Create alert** (Actions → Create log alert):
- Time between notifications: **4 hours**
- Incident autoclose: 1 day
- Notification channel: the email channel

### 5. Chart of emails per day (optional)

Every send logs Resend's own counts. Logging → Log-based metrics → **Create
metric**:

- Type: **Distribution**, name `email_daily_used`
- Filter: `jsonPayload.message="email quota"`
- Field name: `jsonPayload.emailDailyUsed`

Then chart it in Monitoring → Metrics explorer (aggregator: max). Don't put an
alert on this metric: the warn check above already covers 80 a day, and
alerts on log-based metrics may be charged from 2027.

### 6. Check that it works

- Open the health URL: expect `"status":"ok"`.
- In Monitoring → Uptime checks, both checks should be green within 5 minutes.
- To test an alert, temporarily change the warn check's text to
  `Does not contain "nothing-matches-this"`, wait for the email, then change it
  back.
