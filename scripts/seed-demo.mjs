/**
 * Fill the local emulators with a made-up school, for development, demos and
 * screen recordings. Serves both the app and ilmtrack-admin.
 *
 *   npm run emulators       # terminal 1
 *   npm run emulators:seed  # terminal 2: wipes the demo project and re-seeds
 *   npm run start:local     # the app, connected to the emulators
 *
 * **Emulator only, by construction.** The project id must start with `demo-`,
 * which the Firebase CLI and SDKs treat as a project with no cloud resources.
 * The emulator hosts are set here rather than read from any .env file, and no
 * credential is loaded, so this cannot reach production.
 *
 * **Fixtures, not features.** This writes documents directly, in the shapes
 * the app and its Cloud Functions produce, so there is something to look at.
 * It is not a second implementation of any behaviour: everything you then do
 * in the app runs through the app and the real functions. With the functions
 * emulator running, these writes fire the real triggers too
 * (syncClassAdminUserIds, backfillEnrollmentOnStudentCreate, the invite
 * emails). Email is blanked by functions/.env.local, which scripts/emulators.sh
 * refuses to start without.
 *
 * To seed emulators on other ports, set SEED_FIRESTORE_PORT and SEED_AUTH_PORT.
 * The host is always this computer.
 *
 * Deterministic: a seeded random number generator and dates counted back from
 * today, so every run gives the same school with recent activity.
 *
 * Every address is on example.com, a domain reserved for documentation.
 *
 * Plain JavaScript on purpose: the root tsconfig typechecks every .ts file in
 * the repo, and firebase-admin is installed only in functions/, which is where
 * it is loaded from below. Nothing in the app imports this, so Metro never
 * bundles it, and it lives outside functions/ so it is never deployed.
 */
import { createRequire } from 'node:module';

const require = createRequire(new URL('../functions/package.json', import.meta.url));
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');

const PROJECT_ID = process.env.DEMO_PROJECT_ID || 'demo-ilmtrack';
const HOST = '127.0.0.1';
// Only the ports can change, for a second set of emulators beside the usual one.
const FIRESTORE = `${HOST}:${Number(process.env.SEED_FIRESTORE_PORT) || 8280}`;
const AUTH = `${HOST}:${Number(process.env.SEED_AUTH_PORT) || 9299}`;

if (!PROJECT_ID.startsWith('demo-')) {
  console.error(`Refusing to seed "${PROJECT_ID}": the project id must start with "demo-".`);
  process.exit(1);
}

process.env.FIRESTORE_EMULATOR_HOST = FIRESTORE;
process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH;
// Stops google-auth-library probing for a GCP metadata server (a noisy warning).
process.env.GOOGLE_CLOUD_PROJECT = PROJECT_ID;
initializeApp({ projectId: PROJECT_ID });
const db = getFirestore();
const auth = getAuth();

/** Everyone signs in with this. */
const DEMO_PASSWORD = 'demo1234';
const DOMAIN = 'example.com';
const ORG_NAME = 'Sunrise Islamic Academy';
/** The org's timezone is this machine's, so shift times read naturally. */
const TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Weeks of attendance and homework to generate, ending today. */
const WEEKS = 10;
/** Weeks of timekeeping history, plus the current and next week. */
const SHIFT_WEEKS_BACK = 4;

// ── Deterministic randomness ──────────────────────────────────────────────
let seed = 20261126;
function rand() {
  // mulberry32
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
/** @template T @param {Array<[T, number]>} weights @returns {T} */
function pick(weights) {
  const total = weights.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [value, w] of weights) if ((r -= w) < 0) return value;
  return weights[weights.length - 1][0];
}

// ── The cast ──────────────────────────────────────────────────────────────
const email = (first, last) =>
  `${first}.${last}`.toLowerCase().replace(/[^a-z.]/g, '') + `@${DOMAIN}`;
const person = (uid, firstName, lastName, address = email(firstName, lastName)) => ({
  uid, firstName, lastName, email: address,
});

/** Super-admin of ilmtrack-admin. Not a teacher, so no users/{uid} doc. */
const ADMIN = { uid: 'demo-admin', email: `admin@${DOMAIN}`, displayName: 'Demo Admin' };

const PRINCIPAL = person('t-principal', 'Maryam', 'Siddiqui'); // org owner, also teaches
const T_YUSUF = person('t-yusuf', 'Yusuf', 'Rahman');
const T_AISHA = person('t-aisha', 'Aisha', 'Karim');
const T_IBRAHIM = person('t-ibrahim', 'Ibrahim', 'Hassan');
const T_SANA = person('t-sana', 'Sana', 'Malik'); // independent tutor, no org

// A second school whose addresses are easy to remember. admin@ is taken by
// the console super-admin, so its org admin is orgadmin@.
const CRESCENT_ADMIN = person('t-crescent-admin', 'Khadija', 'Noor', `orgadmin@${DOMAIN}`); // org owner, also teaches
const T_TEACHER = person('t-crescent-teacher', 'Hassan', 'Ali', `teacher@${DOMAIN}`);
const T_TEACHER_1 = person('t-crescent-teacher1', 'Zahra', 'Hussein', `teacher1@${DOMAIN}`);

const TEACHERS = [PRINCIPAL, T_YUSUF, T_AISHA, T_IBRAHIM, T_SANA, CRESCENT_ADMIN, T_TEACHER, T_TEACHER_1];

const ORG_ID = 'org-sunrise';
const ORG2_ID = 'org-crescent';
const ORG2_NAME = 'Crescent Quran Institute';
/** Each org and the teacher who owns it (its one admin). */
const ORGS = [
  { id: ORG_ID, name: ORG_NAME, owner: PRINCIPAL },
  { id: ORG2_ID, name: ORG2_NAME, owner: CRESCENT_ADMIN },
];

/**
 * `days` are the days of the week the class meets (0 = Sunday); the first is
 * the day homework is set. `pendingInvite` is a co-teacher invite to an
 * address with no account yet.
 */
const CLASSES = [
  {
    id: 'c-hifz-1', name: 'Hifz Level 1', orgId: ORG_ID,
    description: 'Memorization of Juz Amma with daily revision.',
    owner: T_YUSUF, coTeachers: [PRINCIPAL], days: [1, 3, 5],
    homework: ['Memorize Surah An-Naba 1–10', 'Revise Surah Al-Mulk', "Memorize Surah An-Nazi'at 1–14",
      "Revise last week's ayat with a parent", 'Memorize Surah Abasa', 'Revise Surah At-Takwir'],
  },
  {
    id: 'c-arabic', name: 'Arabic Reading', orgId: ORG_ID,
    description: 'Reading fluency and vocabulary for beginners.',
    owner: T_AISHA, pendingInvite: `new.teacher@${DOMAIN}`, days: [2, 4],
    homework: ['Read page 12 aloud three times', 'Vocabulary list: family words', 'Write the letters with fatha',
      'Practise long vowels worksheet', 'Read the short story on page 18', 'Vocabulary list: colours'],
  },
  {
    id: 'c-studies-3', name: 'Islamic Studies Grade 3', orgId: ORG_ID,
    description: 'Seerah, pillars of Islam and adab.',
    owner: PRINCIPAL, coTeachers: [T_IBRAHIM], days: [6],
    homework: ['Draw the five pillars', 'Story of the Hijrah: three facts', 'Write about kindness to neighbours',
      'Learn the dua before eating', 'Seerah worksheet chapter 4', 'Adab of the masjid quiz prep'],
  },
  {
    id: 'c-tajweed', name: 'Tajweed Intermediate', orgId: ORG_ID,
    description: 'Rules of noon saakin, meem saakin and madd.',
    owner: T_IBRAHIM, days: [0, 3],
    homework: ['Identify ikhfa in Surah Al-Fajr', 'Record recitation of Surah Ad-Duha', 'Madd rules worksheet',
      'Practise qalqalah letters', 'Idgham examples from Juz 30', 'Recite Surah Al-Layl to a parent'],
  },
  {
    id: 'c-qaida', name: 'Weekend Qaida', orgId: ORG_ID,
    description: 'Noorani Qaida for our youngest learners.',
    owner: T_AISHA, days: [0, 6],
    homework: ['Qaida lesson 3, lines 1–5', 'Trace the letters ba, ta, tha', 'Qaida lesson 4 review',
      'Colour the letters sheet', 'Qaida lesson 5, lines 1–4', 'Practise joined letters'],
  },
  {
    id: 'c-tutoring', name: 'Private Quran Tutoring',
    description: 'One-to-one sessions, booked weekly.',
    owner: T_SANA, days: [2],
    homework: ['Revise Surah Al-Kahf 1–10', 'Tajweed: makharij drill', 'Memorize Ayat al-Kursi',
      'Listen to and repeat Surah Yasin 1–12'],
  },

  // Crescent Quran Institute. The Hifz class is in Quran Mode: its students
  // have it switched on and its titles are exactly what Quran Mode writes
  // (composeSurahAyahTitle), so they get the book icon.
  {
    id: 'c-crescent-hifz', name: 'Hifz Juz Amma', orgId: ORG2_ID, quranMode: true,
    description: 'Memorization from An-Naba onwards, with weekly revision.',
    owner: T_TEACHER, coTeachers: [CRESCENT_ADMIN], days: [1, 3],
    homework: ['An-Naba 78:1 - An-Naba 78:16', 'An-Naba 78:17 - An-Naba 78:40',
      "An-Nazi'at 79:1 - An-Nazi'at 79:14", 'Al-Mulk 67:1 - Al-Mulk 67:10',
      'Abasa 80:1 - Abasa 80:23', 'Al-Baqarah 2:255 - Al-Baqarah 2:257',
      'An-Nas 114:1 - Al-Falaq 113:5'],
  },
  {
    id: 'c-crescent-arabic', name: 'Arabic Foundations', orgId: ORG2_ID,
    description: 'Letters, reading and first words.',
    owner: T_TEACHER_1, days: [2, 4],
    homework: ['Read page 6 aloud twice', 'Vocabulary list: numbers 1–10', 'Write the letters with kasra',
      'Practise the sukoon worksheet', 'Vocabulary list: in the classroom'],
  },
  {
    id: 'c-crescent-studies', name: 'Weekend Islamic Studies', orgId: ORG2_ID,
    description: 'Seerah, duas and adab for all ages.',
    owner: CRESCENT_ADMIN, coTeachers: [T_TEACHER_1], days: [0],
    homework: ['Learn the dua for leaving home', 'Seerah: the year of the elephant', 'Write three ways to help at home',
      'Ad-Duha 93:1 - Ad-Duha 93:11', 'Adab of greeting worksheet'],
  },
];

/** Families. Siblings share parents; a child appears once, in one class. */
const FAMILIES = [
  { lastName: 'Ahmed', parents: [{ firstName: 'Omar', registered: true }, { firstName: 'Fatima', registered: true }],
    children: [{ firstName: 'Zayd', classId: 'c-hifz-1' }, { firstName: 'Layla', classId: 'c-qaida' }] },
  { lastName: 'Khan', parents: [{ firstName: 'Bilal', registered: true }],
    children: [{ firstName: 'Hamza', classId: 'c-hifz-1' }, { firstName: 'Noor', classId: 'c-arabic' },
      { firstName: 'Safiya', classId: 'c-qaida' }] },
  { lastName: 'Chaudhry', parents: [{ firstName: 'Hina', registered: true }],
    children: [{ firstName: 'Adam', classId: 'c-studies-3' }, { firstName: 'Inaya', classId: 'c-arabic' }] },
  { lastName: 'Abdullah', parents: [{ firstName: 'Khalid', registered: false }],
    children: [{ firstName: 'Musa', classId: 'c-hifz-1' }] },
  { lastName: 'Patel', parents: [{ firstName: 'Ruqayyah', registered: true }, { firstName: 'Imran', registered: false }],
    children: [{ firstName: 'Yahya', classId: 'c-tajweed' }, { firstName: 'Mariam', classId: 'c-studies-3' }] },
  { lastName: 'Osman', parents: [{ firstName: 'Amina', registered: true }],
    children: [{ firstName: 'Idris', classId: 'c-tajweed' }] },
  { lastName: 'Farooq', parents: [{ firstName: 'Tariq', registered: true }],
    children: [{ firstName: 'Hana', classId: 'c-arabic' }, { firstName: 'Ismail', classId: 'c-qaida' }] },
  { lastName: 'Saleh', parents: [{ firstName: 'Nadia', registered: false }],
    children: [{ firstName: 'Ayaan', classId: 'c-studies-3' }] },
  { lastName: 'Bashir', parents: [{ firstName: 'Samira', registered: true }],
    children: [{ firstName: 'Zainab', classId: 'c-hifz-1' }, { firstName: 'Ali', classId: 'c-tajweed' }] },
  { lastName: 'Mirza', parents: [{ firstName: 'Faisal', registered: true }, { firstName: 'Sadia', registered: true }],
    children: [{ firstName: 'Eesa', classId: 'c-studies-3' }, { firstName: 'Aliya', classId: 'c-arabic' }] },
  { lastName: 'Haddad', parents: [{ firstName: 'Rania', registered: false }],
    children: [{ firstName: 'Yasmin', classId: 'c-qaida' }] },
  { lastName: 'Qureshi', parents: [{ firstName: 'Asif', registered: true }],
    children: [{ firstName: 'Sumayyah', classId: 'c-hifz-1' }, { firstName: 'Harun', classId: 'c-studies-3' }] },
  { lastName: 'Rashid', parents: [{ firstName: 'Lubna', registered: true }],
    children: [{ firstName: 'Ilyas', classId: 'c-tajweed' }, { firstName: 'Huda', classId: 'c-qaida' }] },
  { lastName: 'Nasser', parents: [{ firstName: 'Karim', registered: false }],
    children: [{ firstName: 'Salma', classId: 'c-arabic' }] },
  { lastName: 'Ansari', parents: [{ firstName: 'Mona', registered: true }],
    children: [{ firstName: 'Dawud', classId: 'c-tutoring' }] },
  { lastName: 'Iqbal', parents: [{ firstName: 'Shazia', registered: true }],
    children: [{ firstName: 'Rayyan', classId: 'c-tutoring' }, { firstName: 'Anaya', classId: 'c-studies-3' }] },
  { lastName: 'Hussain', parents: [{ firstName: 'Junaid', registered: true }],
    children: [{ firstName: 'Maryam', classId: 'c-tajweed' }, { firstName: 'Umar', classId: 'c-hifz-1' }] },

  // Crescent Quran Institute. parent@ has a child in each of its classes.
  { lastName: 'Rahim', parents: [{ firstName: 'Asma', registered: true, email: `parent@${DOMAIN}` }],
    children: [{ firstName: 'Yusra', classId: 'c-crescent-hifz' }, { firstName: 'Bilal', classId: 'c-crescent-arabic' },
      { firstName: 'Sami', classId: 'c-crescent-studies' }] },
  { lastName: 'Daud', parents: [{ firstName: 'Rehana', registered: true }],
    children: [{ firstName: 'Amir', classId: 'c-crescent-hifz' }, { firstName: 'Sofia', classId: 'c-crescent-arabic' }] },
  { lastName: 'Karimi', parents: [{ firstName: 'Javed', registered: false }],
    children: [{ firstName: 'Nabil', classId: 'c-crescent-hifz' }] },
  { lastName: 'Lateef', parents: [{ firstName: 'Mariam', registered: true }],
    children: [{ firstName: 'Taha', classId: 'c-crescent-studies' }, { firstName: 'Aisha', classId: 'c-crescent-hifz' }] },
  { lastName: 'Siraj', parents: [{ firstName: 'Omar', registered: false }],
    children: [{ firstName: 'Hiba', classId: 'c-crescent-arabic' }, { firstName: 'Zaki', classId: 'c-crescent-studies' }] },
];

/**
 * Where the org's shifts happen. These are the iOS Simulator's default
 * location (Features > Location > Apple), so Start shift passes the location
 * check there without changing anything.
 */
const LOCATION = {
  id: 'loc-main', name: 'Main Campus', latitude: 37.33490, longitude: -122.00902, radiusM: 300,
};

// ── Helpers ───────────────────────────────────────────────────────────────
/** Midnight local time, `daysAgo` days back (negative = ahead): how the app stores a date. */
function dayStart(daysAgo) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d;
}
const at = (d, hours) => Timestamp.fromDate(new Date(d.getTime() + hours * 3_600_000));
const pad = (n) => String(n).padStart(2, '0');
/** 'YYYY-MM-DD' in local time, the wall-clock form timekeeping uses. */
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** The Monday on or before d (weekStartsOn: 1). */
function mondayOf(d) {
  const m = new Date(d);
  m.setHours(0, 0, 0, 0);
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  return m;
}
/** A wall-clock 'HH:MM' on day d, as an instant. The org timezone is this machine's. */
function instant(d, hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const x = new Date(d);
  x.setHours(h, m, 0, 0);
  return x.getTime();
}

/** Buffers writes and commits every 450, under Firestore's 500 per batch. */
class Writer {
  #batch = db.batch();
  #count = 0;
  #commits = [];
  set(path, data) {
    this.#batch.set(db.doc(path), data);
    if (++this.#count >= 450) this.#commit();
  }
  #commit() {
    this.#commits.push(this.#batch.commit());
    this.#batch = db.batch();
    this.#count = 0;
  }
  async done() {
    if (this.#count > 0) this.#commit();
    await Promise.all(this.#commits);
  }
}

async function wipe() {
  const urls = [
    `http://${FIRESTORE}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
    `http://${AUTH}/emulator/v1/projects/${PROJECT_ID}/accounts`,
  ];
  for (const url of urls) {
    const res = await fetch(url, { method: 'DELETE' }).catch(() => null);
    if (!res?.ok) {
      throw new Error(`Could not reach the emulator at ${url}. Is it running? (npm run emulators)`);
    }
  }
}

// ── Main ──────────────────────────────────────────────────────────────────
async function main() {
  await wipe();
  const w = new Writer();
  const createdTs = Timestamp.fromDate(dayStart(WEEKS * 7 + 14));

  // Auth accounts. All verified: the app and the console both require it.
  const parentUid = (f, first) => `p-${f.lastName}-${first}`.toLowerCase();
  const parentAccounts = FAMILIES.flatMap((f) =>
    f.parents.filter((p) => p.registered)
      .map((p) => person(parentUid(f, p.firstName), p.firstName, f.lastName, p.email))
  );
  /** A parent's address: the family's own, or first.last@. */
  const parentEmail = (f, p) => p.email ?? email(p.firstName, f.lastName);
  await auth.createUser({
    uid: ADMIN.uid, email: ADMIN.email, displayName: ADMIN.displayName,
    emailVerified: true, password: DEMO_PASSWORD,
  });
  await auth.setCustomUserClaims(ADMIN.uid, { role: 'super-admin' });
  for (const p of [...TEACHERS, ...parentAccounts]) {
    await auth.createUser({
      uid: p.uid, email: p.email, displayName: `${p.firstName} ${p.lastName}`,
      emailVerified: true, password: DEMO_PASSWORD,
    });
  }

  // Organizations.
  for (const org of ORGS) {
    w.set(`organizations/${org.id}`, {
      name: org.name,
      members: [{ userId: org.owner.uid, email: org.owner.email, role: 'owner' }],
      memberUserIds: [org.owner.uid],
      createdAt: createdTs, updatedAt: createdTs,
    });
  }

  // Class membership: owner + accepted co-teachers.
  const classMembers = new Map(
    CLASSES.map((c) => [c.id, [c.owner.uid, ...(c.coTeachers || []).map((t) => t.uid)]])
  );
  /** classId -> [{ id, parentUserIds, reliability }] */
  const studentsByClass = new Map(CLASSES.map((c) => [c.id, []]));

  for (const c of CLASSES.filter((c) => c.pendingInvite)) {
    w.set(`adminInvites/invite-${c.id}`, {
      email: c.pendingInvite, classId: c.id, status: 'pending', createdAt: at(dayStart(3), 10),
    });
  }

  // Students, parents, enrollments, pending parent invites.
  const childrenOf = new Map(); // parent uid -> student ids
  for (const f of FAMILIES) {
    for (const child of f.children) {
      const cls = CLASSES.find((c) => c.id === child.classId);
      const id = `s-${child.firstName}-${f.lastName}`.toLowerCase();
      const parents = f.parents.map((p) => ({
        firstName: p.firstName,
        lastName: f.lastName,
        email: parentEmail(f, p),
        ...(p.registered ? { userId: parentUid(f, p.firstName) } : {}),
        inviteStatus: p.registered ? 'accepted' : 'sent',
        inviteSentAt: createdTs,
      }));
      const parentUserIds = f.parents.filter((p) => p.registered).map((p) => parentUid(f, p.firstName));
      for (const uid of parentUserIds) childrenOf.set(uid, [...(childrenOf.get(uid) || []), id]);

      w.set(`students/${id}`, {
        firstName: child.firstName, lastName: f.lastName,
        classId: cls.id, teacherId: cls.owner.uid,
        parents, parentUserIds,
        invitedTeacherIds: classMembers.get(cls.id),
        // Add Homework opens in Quran Mode for them, as if switched on before.
        ...(cls.quranMode ? { surahAyahMode: true } : {}),
        createdAt: createdTs, updatedAt: createdTs,
      });
      // Same id backfillEnrollmentOnStudentCreate derives, so the trigger and
      // this write converge on one document.
      w.set(`enrollments/${id}_${cls.id}`, {
        studentId: id, classId: cls.id, active: true, joinedAt: createdTs, createdAt: createdTs,
      });
      for (const p of f.parents.filter((p) => !p.registered)) {
        w.set(`invites/invite-${id}-${p.firstName.toLowerCase()}`, {
          email: parentEmail(f, p), studentId: id, teacherId: cls.owner.uid,
          status: 'pending', createdAt: createdTs,
        });
      }
      // Each child has a steady tendency, so reports show a believable spread.
      studentsByClass.get(cls.id).push({ id, parentUserIds, reliability: 0.7 + rand() * 0.3 });
    }
  }

  for (const c of CLASSES) {
    w.set(`classes/${c.id}`, {
      name: c.name, description: c.description, teacherId: c.owner.uid,
      ...(c.orgId ? { orgId: c.orgId } : {}),
      admins: [
        ...(c.coTeachers || []).map((t) => ({
          email: t.email, userId: t.uid, inviteStatus: 'accepted', inviteSentAt: createdTs, acceptedAt: createdTs,
        })),
        ...(c.pendingInvite
          ? [{ email: c.pendingInvite, inviteStatus: 'pending', inviteSentAt: at(dayStart(3), 10) }]
          : []),
      ],
      // syncClassAdminUserIds derives the same value from admins[].
      adminUserIds: classMembers.get(c.id),
      studentCount: studentsByClass.get(c.id).length,
      createdAt: createdTs, updatedAt: createdTs,
    });
  }

  // User profiles.
  for (const t of TEACHERS) {
    w.set(`users/${t.uid}`, {
      uid: t.uid, email: t.email, firstName: t.firstName, lastName: t.lastName, role: 'teacher',
      emailVerified: true,
      classIds: CLASSES.filter((c) => c.owner.uid === t.uid).map((c) => c.id),
      adminClassIds: CLASSES.filter((c) => c.coTeachers?.some((x) => x.uid === t.uid)).map((c) => c.id),
      createdAt: createdTs, updatedAt: createdTs,
    });
  }
  for (const p of parentAccounts) {
    w.set(`users/${p.uid}`, {
      uid: p.uid, email: p.email, firstName: p.firstName, lastName: p.lastName, role: 'parent',
      emailVerified: true, studentIds: childrenOf.get(p.uid) || [],
      createdAt: createdTs, updatedAt: createdTs,
    });
  }

  // Attendance and homework, for every class meeting in the last WEEKS weeks.
  let attendance = 0;
  let homework = 0;
  for (const c of CLASSES) {
    const students = studentsByClass.get(c.id);
    const teachers = [c.owner, ...(c.coTeachers || [])];
    let meeting = 0;
    for (let daysAgo = WEEKS * 7; daysAgo >= 0; daysAgo--) {
      const day = dayStart(daysAgo);
      if (!c.days.includes(day.getDay())) continue;
      const teacher = teachers[meeting % teachers.length];
      for (const s of students) {
        const status = pick([
          ['present', 80 * s.reliability], ['late', 8], ['absent', 6 / s.reliability], ['excused', 4],
        ]);
        w.set(`attendance/a-${c.id}-${daysAgo}-${s.id}`, {
          studentId: s.id, classId: c.id, teacherId: teacher.uid,
          parentUserIds: s.parentUserIds, invitedTeacherIds: classMembers.get(c.id),
          date: Timestamp.fromDate(day), status,
          ...(status === 'excused' ? { notes: 'Family travel' } : {}),
          createdAt: at(day, 17), updatedAt: at(day, 17),
        });
        attendance++;
      }

      if (day.getDay() === c.days[0]) {
        const title = c.homework[meeting % c.homework.length];
        const due = new Date(day.getTime() + 7 * 86_400_000);
        const isOpen = daysAgo < 7;
        for (const s of students) {
          const status = isOpen
            ? 'assigned'
            : pick([
                ['completed', 76 * s.reliability], ['late', 10], ['incomplete', 9 / s.reliability], ['assigned', 5],
              ]);
          const evaluation = status === 'completed'
            ? pick([[5, 40], [4, 35], [3, 18], [2, 7]])
            : status === 'late' ? pick([[3, 50], [2, 35], [4, 15]]) : undefined;
          w.set(`homework/h-${c.id}-${daysAgo}-${s.id}`, {
            studentId: s.id, classId: c.id, teacherId: teacher.uid,
            parentUserIds: s.parentUserIds, invitedTeacherIds: classMembers.get(c.id),
            title, dueDate: Timestamp.fromDate(due), status,
            ...(evaluation ? { evaluation } : {}),
            ...(status === 'completed' || status === 'late'
              ? { completedAt: at(due, status === 'late' ? 30 : -20) } : {}),
            createdAt: at(day, 16), updatedAt: at(day, 16),
          });
          homework++;
        }
      }
      meeting++;
    }
  }

  // Timekeeping: settings, weekly schedules, and finished time entries.
  // Shapes follow functions/src/timeclock.ts (startShift, closeEntry). Every
  // org teacher gets a shift for each meeting of a class they own.
  const nowTs = Timestamp.now();
  const firstMonday = mondayOf(dayStart(SHIFT_WEEKS_BACK * 7));
  const now = Date.now();
  let shifts = 0;
  let entries = 0;
  for (const { id: orgId, owner } of ORGS) {
    w.set(`timekeeping/${orgId}`, {
      orgId, enabled: true, timezone: TIMEZONE, weekStartsOn: 1,
      locations: [LOCATION], updatedAt: nowTs, updatedBy: owner.uid,
    });

    const orgTeachers = TEACHERS.filter((t) => CLASSES.some((c) => c.orgId === orgId && c.owner.uid === t.uid));
    for (let week = 0; week <= SHIFT_WEEKS_BACK + 1; week++) {
      const monday = new Date(firstMonday);
      monday.setDate(monday.getDate() + week * 7);
      const weekStart = ymd(monday);

      for (const t of orgTeachers) {
        const weekShifts = [];
        for (let offset = 0; offset < 7; offset++) {
          const day = new Date(monday);
          day.setDate(day.getDate() + offset);
          for (const c of CLASSES.filter((c) => c.orgId === orgId && c.owner.uid === t.uid)) {
            if (!c.days.includes(day.getDay())) continue;
            const weekend = day.getDay() === 0 || day.getDay() === 6;
            const [start, end] = weekend ? ['10:00', '12:00'] : ['16:00', '18:00'];
            const date = ymd(day);
            const shift = { id: `sh-${c.id}-${date}`, date, start, end, locationId: LOCATION.id };
            weekShifts.push(shift);
            shifts++;

            // Past shifts mostly got worked; a few were missed ("Not started").
            const startAt = instant(day, start);
            const endAt = instant(day, end);
            if (endAt > now || rand() < 0.08) continue;
            const began = startAt + Math.round((rand() * 13 - 5) * 60_000);
            // For Timekeeping's reports: some shifts nobody pressed End on, and
            // some an admin added because Start was never pressed.
            const byItself = entries % 8 === 3;
            const added = entries % 15 === 7;
            const ended = byItself ? endAt : endAt - Math.round(rand() * 6 * 60_000);
            const segments = rand() < 0.3
              ? [ // took a 10-minute break mid-shift
                  { start: began, end: startAt + 55 * 60_000 },
                  { start: startAt + 65 * 60_000, end: ended },
                ]
              : [{ start: began, end: ended }];
            let workedMs = 0;
            for (const s of segments) workedMs += Math.max(0, Math.min(s.end, endAt) - Math.max(s.start, startAt));

            const entryId = `${orgId}_${t.uid}_${date}_${shift.id}`;
            w.set(`timeEntries/${entryId}`, {
              orgId, teacherId: t.uid, shiftId: shift.id, date, weekStart,
              startAt: Timestamp.fromMillis(startAt), endAt: Timestamp.fromMillis(endAt),
              timezone: TIMEZONE, locationId: LOCATION.id, locationName: LOCATION.name,
              status: 'done', endedBy: added ? 'admin' : byItself ? 'schedule' : 'teacher',
              ...(added ? { correction: { by: owner.uid, at: nowTs, reason: 'Phone battery died' }, original: null } : {}),
              segments: segments.map((s) => ({ start: Timestamp.fromMillis(s.start), end: Timestamp.fromMillis(s.end) })),
              workedMinutes: Math.floor(workedMs / 60_000),
              createdAt: Timestamp.fromMillis(began), updatedAt: Timestamp.fromMillis(ended),
            });
            entries++;
          }
        }
        w.set(`schedules/${orgId}_${t.uid}_${weekStart}`, {
          orgId, teacherId: t.uid, weekStart, shifts: weekShifts,
          updatedAt: nowTs, updatedBy: owner.uid,
        });
      }
    }
  }

  // ilmtrack-admin's feature flag; the app's VersionGate field stays unset.
  w.set('config/app', { features: { orgAdminTransfer: true } });
  await w.done();

  const students = FAMILIES.reduce((n, f) => n + f.children.length, 0);
  console.log(`Seeded ${PROJECT_ID}: ${ORGS.length} organizations, ${CLASSES.length} classes, ${students} students, ` +
    `${TEACHERS.length} teachers, ${parentAccounts.length} parent accounts, ` +
    `${attendance} attendance and ${homework} homework records, ` +
    `${shifts} shifts with ${entries} finished time entries (timezone ${TIMEZONE}).\n`);
  console.log(`Every account's password is "${DEMO_PASSWORD}".\n`);
  console.log(`  org owner + teacher   ${PRINCIPAL.email}   (${ORG_NAME})`);
  for (const t of TEACHERS.slice(1, 4)) console.log(`  teacher               ${t.email}`);
  console.log(`  tutor, no org         ${T_SANA.email}`);
  console.log(`  parent                ${parentAccounts[0].email}   (two children)`);
  console.log(`  console super-admin   ${ADMIN.email}   (ilmtrack-admin only)`);
  console.log(`\n  ${ORG2_NAME}, the easy-to-remember logins:`);
  console.log(`  org admin + teacher   ${CRESCENT_ADMIN.email}`);
  console.log(`  teacher               ${T_TEACHER.email}   (Hifz class, Quran Mode homework)`);
  console.log(`  teacher               ${T_TEACHER_1.email}`);
  console.log(`  parent                parent@${DOMAIN}   (three children)`);
  console.log('\nEmulator UI: http://127.0.0.1:4200');
  process.exit(0);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
