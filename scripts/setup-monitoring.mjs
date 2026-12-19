/**
 * Set up Google Cloud Monitoring for ilmTrack's health check, from the command
 * line, so it can be recreated in any project. What it sets up, and what each
 * alert means, is in docs/monitoring.md.
 *
 *   npm run monitoring:setup -- --project ilmtrack-f6c8c --email you@example.com --dry-run
 *   npm run monitoring:setup -- --project ilmtrack-f6c8c --email you@example.com
 *
 * --dry-run only reads: it prints what would be created or updated and
 * changes nothing.
 *
 * **Safe to run again.** Everything is found by its display name (the email
 * channel by its address, the metric by its name) and updated in place, so a
 * second run gives the same setup, not a second copy. Change a setting here
 * and run it again to apply it.
 *
 * Uses your gcloud login (`gcloud auth login`), through the REST APIs, so no
 * alpha or beta gcloud components are needed. Set GCLOUD if gcloud isn't on
 * your PATH. Your account needs the Monitoring Editor and Logs Configuration
 * Writer roles on the project (Owner has both).
 *
 * The alert email address comes from --email and is never stored in the repo.
 *
 * --budget sets the monthly budget alert (default 5, in the billing account's
 * currency). It needs Billing Account Costs Manager (or Administrator) on the
 * billing account, as well as the roles above.
 */
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({
  options: {
    project: { type: 'string' },
    email: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
    // Monthly budget, in the billing account's currency: emails at 50%, 90% and 100%.
    budget: { type: 'string', default: '5' },
  },
});
const PROJECT = args.project;
const EMAIL = args.email;
const DRY = args['dry-run'];
const BUDGET = args.budget;
if (!/^\d+$/.test(BUDGET) || Number(BUDGET) < 1) {
  console.error('--budget must be a whole number, 1 or more (the monthly amount).');
  process.exit(1);
}
if (!PROJECT || !EMAIL) {
  console.error('Usage: npm run monitoring:setup -- --project <id> --email <address> [--dry-run]');
  process.exit(1);
}

// Must match functions/src/health.ts (region) and docs/monitoring.md.
const HOST = `us-central1-${PROJECT}.cloudfunctions.net`;
const PATH = '/health';
const NAMES = {
  channel: 'ilmTrack alerts email',
  failCheck: 'ilmTrack health - fail',
  warnCheck: 'ilmTrack health - warn',
  failAlert: 'ilmTrack health - fail',
  warnAlert: 'ilmTrack health - warn',
  errorAlert: 'ilmTrack function errors',
  metric: 'email_daily_used',
  budget: 'ilmTrack monthly budget',
};
const HOURS = (h) => `${h * 3600}s`;

// Errors from any function. Cloud Run also logs every 5xx response at ERROR,
// so the health endpoint's own 503 is left out: the fail alert covers it.
const ERROR_FILTER = [
  'resource.type="cloud_run_revision"',
  'severity>=ERROR',
  'NOT (resource.labels.service_name="health" AND log_id("run.googleapis.com/requests"))',
].join('\n');

// --- REST helpers -----------------------------------------------------------

const gcloud = process.env.GCLOUD || 'gcloud';
let token;
try {
  token = execFileSync(gcloud, ['auth', 'print-access-token'], { encoding: 'utf8' }).trim();
} catch {
  console.error(`Couldn't get a token from "${gcloud} auth print-access-token". Run "gcloud auth login", or set GCLOUD to gcloud's path.`);
  process.exit(1);
}

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      // Bill and rate-limit the calls to this project, not gcloud's own.
      'x-goog-user-project': PROJECT,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const err = new Error(`${method} ${url} → ${res.status}: ${json.error?.message ?? text}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

const MON = `https://monitoring.googleapis.com/v3/projects/${PROJECT}`;
const LOG = `https://logging.googleapis.com/v2/projects/${PROJECT}`;
const USAGE = `https://serviceusage.googleapis.com/v1/projects/${PROJECT}/services`;

async function listAll(url, key) {
  const out = [];
  let pageToken = '';
  do {
    const sep = url.includes('?') ? '&' : '?';
    const page = await api('GET', pageToken ? `${url}${sep}pageToken=${pageToken}` : url);
    out.push(...(page[key] ?? []));
    pageToken = page.nextPageToken ?? '';
  } while (pageToken);
  return out;
}

function report(action, what) {
  console.log(`${DRY && action !== 'keep' ? '[dry run] would ' : ''}${action}: ${what}`);
}

// --- Steps ------------------------------------------------------------------

async function enableApis() {
  for (const svc of ['monitoring.googleapis.com', 'logging.googleapis.com', 'billingbudgets.googleapis.com']) {
    const { state } = await api('GET', `${USAGE}/${svc}`);
    if (state === 'ENABLED') {
      report('keep', `${svc} is enabled`);
      continue;
    }
    report('enable', svc);
    if (!DRY) await api('POST', `${USAGE}/${svc}:enable`, {});
  }
}

async function ensureChannel() {
  const channels = await listAll(`${MON}/notificationChannels`, 'notificationChannels');
  const found = channels.find(
    (c) => c.type === 'email' && c.labels?.email_address?.toLowerCase() === EMAIL.toLowerCase(),
  );
  if (found) {
    report('keep', `email channel "${found.displayName}"`);
    return found.name;
  }
  report('create', `email channel "${NAMES.channel}"`);
  if (DRY) return `${MON}/notificationChannels/NEW`;
  const made = await api('POST', `${MON}/notificationChannels`, {
    type: 'email',
    displayName: NAMES.channel,
    labels: { email_address: EMAIL },
    enabled: true,
  });
  return made.name;
}

function uptimeBody(displayName, warn) {
  return {
    displayName,
    monitoredResource: { type: 'uptime_url', labels: { project_id: PROJECT, host: HOST } },
    httpCheck: {
      path: PATH,
      port: 443,
      useSsl: true,
      validateSsl: true,
      requestMethod: 'GET',
      acceptedResponseStatusCodes: warn
        // A fail (503) on its own shouldn't also send a warn email.
        ? [{ statusClass: 'STATUS_CLASS_2XX' }, { statusValue: 503 }]
        : [{ statusClass: 'STATUS_CLASS_2XX' }],
    },
    contentMatchers: warn ? [{ content: '"warn"', matcher: 'NOT_CONTAINS_STRING' }] : [],
    period: '300s',
    timeout: '10s',
    // Three is the minimum. Fixing them keeps the run count (and cost) known:
    // 2 checks × 3 regions × every 5 minutes ≈ 52,000 runs a month, against
    // 1 million free.
    selectedRegions: ['USA_OREGON', 'USA_IOWA', 'USA_VIRGINIA'],
  };
}

async function ensureUptime(existing, displayName, warn) {
  const body = uptimeBody(displayName, warn);
  const found = existing.find((c) => c.displayName === displayName);
  if (found) {
    report('update', `uptime check "${displayName}"`);
    if (DRY) return found.name.split('/').pop();
    const mask = 'displayName,httpCheck,contentMatchers,period,timeout,selectedRegions';
    await api('PATCH', `https://monitoring.googleapis.com/v3/${found.name}?updateMask=${mask}`, body);
    return found.name.split('/').pop();
  }
  report('create', `uptime check "${displayName}"`);
  if (DRY) return 'NEW';
  const made = await api('POST', `${MON}/uptimeCheckConfigs`, body);
  return made.name.split('/').pop();
}

function uptimePolicy(displayName, checkId, channel, { duration, renotify, doc }) {
  return {
    displayName,
    combiner: 'OR',
    documentation: { mimeType: 'text/markdown', content: doc },
    conditions: [{
      displayName: `${displayName}: check failing`,
      // The same condition the console builds for an uptime check: more than
      // one region failing, for the whole duration.
      conditionThreshold: {
        filter: [
          'metric.type="monitoring.googleapis.com/uptime_check/check_passed"',
          'resource.type="uptime_url"',
          `metric.label.check_id="${checkId}"`,
        ].join(' AND '),
        aggregations: [{
          alignmentPeriod: '1200s',
          perSeriesAligner: 'ALIGN_NEXT_OLDER',
          crossSeriesReducer: 'REDUCE_COUNT_FALSE',
          groupByFields: ['resource.label.*'],
        }],
        comparison: 'COMPARISON_GT',
        thresholdValue: 1,
        duration,
        trigger: { count: 1 },
      },
    }],
    alertStrategy: {
      notificationPrompts: ['OPENED', 'CLOSED'],
      notificationChannelStrategy: [{ notificationChannelNames: [channel], renotifyInterval: renotify }],
    },
    notificationChannels: [channel],
    enabled: true,
  };
}

function errorPolicy(channel) {
  return {
    displayName: NAMES.errorAlert,
    combiner: 'OR',
    documentation: {
      mimeType: 'text/markdown',
      content: 'A Cloud Function logged an error. Open Logs Explorer with the query in docs/monitoring.md to see which one.',
    },
    conditions: [{
      displayName: 'Function logged an error',
      conditionMatchedLog: { filter: ERROR_FILTER },
    }],
    alertStrategy: {
      // At most one email every 4 hours, however many errors.
      notificationRateLimit: { period: HOURS(4) },
      autoClose: HOURS(24),
    },
    notificationChannels: [channel],
    enabled: true,
  };
}

async function ensurePolicy(existing, body) {
  const found = existing.find((p) => p.displayName === body.displayName);
  if (found) {
    report('update', `alert "${body.displayName}"`);
    // No updateMask: the whole policy is replaced with this one.
    if (!DRY) await api('PATCH', `https://monitoring.googleapis.com/v3/${found.name}`, body);
    return;
  }
  report('create', `alert "${body.displayName}"`);
  if (!DRY) await api('POST', `${MON}/alertPolicies`, body);
}

async function ensureMetric() {
  const body = {
    name: NAMES.metric,
    description: "Resend's emails-sent-today count, logged by each send (systemStatus.ts). For charts only: no alert.",
    filter: 'jsonPayload.message="email quota"',
    valueExtractor: 'EXTRACT(jsonPayload.emailDailyUsed)',
    metricDescriptor: { metricKind: 'DELTA', valueType: 'DISTRIBUTION', unit: '1' },
    bucketOptions: { linearBuckets: { numFiniteBuckets: 25, width: 5, offset: 0 } },
  };
  let exists = true;
  try {
    await api('GET', `${LOG}/metrics/${NAMES.metric}`);
  } catch (err) {
    if (err.status !== 404) throw err;
    exists = false;
  }
  report(exists ? 'update' : 'create', `log metric "${NAMES.metric}"`);
  if (DRY) return;
  if (exists) await api('PUT', `${LOG}/metrics/${NAMES.metric}`, body);
  else await api('POST', `${LOG}/metrics`, body);
}

// A budget on the project's billing account, emailing the same channel when
// the month's spend passes 50%, 90% and 100% of --budget (and when the
// forecast says it will reach 100%). An alert only: nothing is switched off.
async function ensureBudget(channel) {
  const { billingAccountName, billingEnabled } = await api(
    'GET',
    `https://cloudbilling.googleapis.com/v1/projects/${PROJECT}/billingInfo`,
  );
  if (!billingEnabled || !billingAccountName) {
    report('skip', 'budget: billing is not enabled on this project');
    return;
  }
  const { projectNumber } = await api('GET', `https://cloudresourcemanager.googleapis.com/v1/projects/${PROJECT}`);
  const BUDGETS = `https://billingbudgets.googleapis.com/v1/${billingAccountName}/budgets`;
  const body = {
    displayName: NAMES.budget,
    budgetFilter: { projects: [`projects/${projectNumber}`] },
    // No currency given: the billing account's own is used.
    amount: { specifiedAmount: { units: BUDGET } },
    thresholdRules: [
      { thresholdPercent: 0.5 },
      { thresholdPercent: 0.9 },
      { thresholdPercent: 1.0 },
      { thresholdPercent: 1.0, spendBasis: 'FORECASTED_SPEND' },
    ],
    notificationsRule: { monitoringNotificationChannels: [channel] },
  };
  let budgets = [];
  try {
    budgets = await listAll(BUDGETS, 'budgets');
  } catch (err) {
    // A dry run doesn't turn the Budgets API on, so it can't list yet.
    if (!(DRY && err.status === 403)) throw err;
  }
  const found = budgets.find((b) => b.displayName === NAMES.budget);
  report(found ? 'update' : 'create', `budget "${NAMES.budget}" (${BUDGET} a month)`);
  if (DRY) return;
  if (found) {
    const mask = 'displayName,budgetFilter,amount,thresholdRules,notificationsRule';
    await api('PATCH', `https://billingbudgets.googleapis.com/v1/${found.name}?updateMask=${mask}`, body);
  } else {
    await api('POST', BUDGETS, body);
  }
}

async function main() {
  console.log(`Project ${PROJECT}, checking https://${HOST}${PATH}\n`);
  await enableApis();
  const channel = await ensureChannel();

  const checks = await listAll(`${MON}/uptimeCheckConfigs`, 'uptimeCheckConfigs');
  const failId = await ensureUptime(checks, NAMES.failCheck, false);
  const warnId = await ensureUptime(checks, NAMES.warnCheck, true);

  const policies = await listAll(`${MON}/alertPolicies`, 'alertPolicies');
  await ensurePolicy(policies, uptimePolicy(NAMES.failAlert, failId, channel, {
    duration: '300s',
    renotify: HOURS(4),
    doc: 'ilmTrack /health reports **fail** or isn\'t answering. Open the health page in ilmTrack Admin, then see "What fail means" in docs/monitoring.md.',
  }));
  await ensurePolicy(policies, uptimePolicy(NAMES.warnAlert, warnId, channel, {
    duration: '600s',
    renotify: HOURS(24),
    doc: 'ilmTrack /health reports **warn**: still working, but needs attention soon. See "What warn means" in docs/monitoring.md.',
  }));
  await ensurePolicy(policies, errorPolicy(channel));

  await ensureMetric();
  await ensureBudget(channel);
  console.log(DRY ? '\nDry run: nothing was changed.' : '\nDone. Uptime checks turn green within about 5 minutes.');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
