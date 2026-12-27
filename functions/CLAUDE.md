# functions/

Firebase Cloud Functions v2. All use Admin SDK (bypasses security rules).

## Cloud Functions (functions/src/index.ts)

### notifyParentsOnHomework
- Trigger: `onDocumentCreated('homework/{homeworkId}')`
- Sends Expo push notifications to all accepted parents of the student

### sendParentInviteEmail
- Trigger: `onDocumentCreated('invites/{inviteId}')`
- Sends invite email via Resend to the parent's email address
- Skips an invite with `emailBatched: true`: `importStudents` emails those itself, in batches
- The email itself is `parentInviteEmail()` in `email.ts`, shared with `importStudents`, so the two send the same thing
- A parent with a verified account (`parentsWithAccounts()` in `people.ts`) is told to open the app, anyone else to download it and sign up. Invites always start `pending`, so the status can't tell

### sendTeacherInviteEmail
- Trigger: `onDocumentCreated('adminInvites/{inviteId}')`
- The email is `teacherInviteEmail()` in `email.ts`. An invite created as `accepted` is for someone with an account: they're told the class is on their Classes tab. A `pending` one says to download the app and sign up
- Every email's text lives in `email.ts`, with typed names escaped; the ones to users share `withHeader()`

### notifyAdminOnTeacherSignup
- Trigger: `onDocumentUpdated('users/{userId}')`
- Fires when `emailVerified` flips from falsy to `true` AND role is `teacher`
- Sends email to `ADMIN_EMAIL` env var

### sendWelcomeEmail
- Trigger: `onDocumentUpdated('users/{userId}')`
- Fires when `emailVerified` flips to `true`, for teachers and parents; re-checks the address with Firebase Auth, since the app writes that field
- The email is `welcomeEmail()` in `email.ts`: next steps by role, and for teachers how to get a school set up or be added to one by replying. Replies go to the support inbox
- Account email only (no opt-in needed). Don't add promotions to it

### onInviteAccepted
- Trigger: `onDocumentUpdated('invites/{inviteId}')`
- Fires when `status` changes to `'accepted'`
- Updates student doc: sets parent's `inviteStatus` + `userId`, adds to `parentUserIds`
- Backfills `parentUserIds` on all homework + attendance docs for that student

### onTeacherInviteAccepted
- Trigger: `onDocumentUpdated('adminInvites/{inviteId}')`
- Fires when `status` changes to `'accepted'`
- Updates class doc: sets admin's `inviteStatus` + `userId`
- Backfills `invitedTeacherIds` on all student + homework + attendance docs in that class

### syncStudentClassesOnEnrollment (functions/src/studentClasses.ts)
- Trigger: `onDocumentWritten('enrollments/{enrollmentId}')`
- Sets the student's `classIds`, `classId`, `teacherId` and `invitedTeacherIds` outright from their active enrolments and those class docs. Re-runnable; the one place these are worked out

### deleteStudentData / deleteClassData (callables)
- `deleteClassData`: a school's class only by the school's admins, any other by its owner
- A student in another class that still exists only leaves this one: this class's homework, attendance and enrolment go, the rest stays. Otherwise the student, all their records, parent links and invites go
- `deleteStudentData` is for the class's teachers and the school's org admins. With `recount: true` (app 1.19 on) it sets `studentCount` itself; older builds don't send it and decrement the count themselves. Always recount once the minimum version is 1.19
- Tests: `tests/studentClasses.test.ts`

### onTeacherRemoved
- Trigger: `onDocumentUpdated('classes/{classId}')`
- On any change of accepted teachers, runs `syncStudentClasses` for everyone enrolled in the class
- Detects removed admin userIds by comparing before/after `admins[]`
- Removes their userId from `invitedTeacherIds` on all student + homework + attendance docs
- Gives the homework and attendance they wrote the owner's `teacherId`, because the rules let a record's `teacherId` read it
- The owner counts as a teacher, so a co-teacher who becomes the owner isn't treated as removed

## Who teaches a class (functions/src/classTeachers.ts)
The only place `admins`, `adminUserIds` and `teacherId` of a class change from the app.
- `addCoTeacher({classId, email})` / `removeCoTeacher({classId, email})` — the class owner or its school's admins. A verified teacher account is added at once (`accepted`); any other address waits as `pending` until they sign up and verify
- `transferClass({classId, toUserId})` — the school's admins only, to someone at the school. Records first, then the class; re-runnable. The old owner stays as a co-teacher
- `closeTeacherAccount({nextAdmins})` — deletes the caller's own classes, co-teaching and profile; a school's classes go to its admin (owner first, then `heirOf`'s order). The only admin of a school names the next in `nextAdmins` ({orgId: uid}), else it is refused with nothing changed, unless nobody else is there. This is the one place ilmTrack writes `organizations`
- `deleteClassAndRecords` — shared by `closeTeacherAccount` and `deleteClassData`
- Tests: `tests/classTeachers.test.ts`

## Other people's names (functions/src/people.ts)
Clients can't read another person's `users` document, so these return names after checking the caller's reason.
- `getOrgPeople({orgId, uids, teachers?})` — the school's admins; people who teach, administer or have hours there
- `getClassRoster({classId})` — the school's admins; the names in one of its classes, no records
- `getParentNames({studentId})` — the student's teachers
- `getClassTeachers({classId})` — the class's teachers and the school's org admins; the co-teachers' names
- `unlinkStudentParents({studentId, emails})` — only builds before 1.19 call it, before removing a parent; `removeParent` does it now

## Changing a student (functions/src/students.ts)
For the class's teachers and the school's org admins, unless it says otherwise.
- `getSchoolStudent({classId, studentId})` — org admins only: the student, their parents, and their classes at that school (never one elsewhere)
- `updateStudentName` — the name only
- `saveParent({..., replaces?})` — adds a parent, or changes the one whose email is `replaces`. Two at most. A new email takes the student off the old account and sends a new invite; a signed-up parent's name isn't changed
- `removeParent` — never the only parent; safe to repeat
- Tests: `tests/students.test.ts`

## Adding students (functions/src/enrollment.ts)
Pure rules (`mayOffer`: whose children may be shown; `looksLikeSameChild`) are in `enrollmentCore.ts`, tested without the emulator.
- `findChildren({classId, email})` — that parent's children in a class the caller teaches or in the same school; names only. The parent's name comes back too: their account's once they've signed up (`signedUp`), else as a teacher typed it
- `enrollStudent({classId, studentId, email})` — the same record in one more class (`enrollInClass`); re-checks what `findChildren` would show, so an id can't be guessed. Repeatable
- `addStudent({classId, requestId, student, differentFrom})` — a new child; `similar` and nothing written if the name is close to one of the parent's. `requestId` becomes the student's id, so a retry adds one child
- Allowed for the class owner, accepted co-teachers and the school's admins (`mayAddTo`, shared with the import)
- An enrolment and the student's access lists are written together: the app's roster reads the student the moment the enrolment appears
- Tests: `tests/enrollmentCore.test.ts`, `tests/enrollment.test.ts`

## Student import (functions/src/importStudents.ts)
Pure checks (row rules, duplicate test) are in `importStudentsCore.ts`, tested without the emulator.
- `importStudents({classId, students, dryRun})` — adds up to 200 students to one class, called by the console (ilmTrack Admin) from a CSV upload. Each student is written as `addStudent` writes one (same fields, one `invites` doc per parent) plus its enrolment. The invites carry `emailBatched: true`, so `sendParentInviteEmail` skips them, and the function sends the same email itself through Resend's batch endpoint (`sendEmailBatch` in `email.ts`: 100 per request, one request at a time, retried with an idempotency key when Resend says too fast). One trigger per invite would fire hundreds of requests at once against Resend's 10 a second, and the excess would be dropped. The result's `emails` says how many went out. **Change both together.** Allowed for the class owner, accepted co-teachers, and the class's org admins (the app has no screen for org admins to do it yet; deliberate). A child the school already has under the same name and a shared parent is enrolled, not added again (`joins`), with no new invite; a close name is added but pointed out (`similarTo`). `dryRun` returns every row's status without writing, for the console's preview. Re-runnable: a row with the same name and a shared parent email as a student already in the class (active enrolments, plus `students.classId`) is skipped; `studentCount` is set from a real count. One real run per class at a time: `importLocks/{classId}` (no client access), taken in a transaction, expires after 10 minutes if a run dies
- Tests: `tests/importStudentsCore.test.ts` (pure), `tests/email.test.ts` (batching, Resend mocked) and `tests/importStudents.test.ts` (callable against the emulator)

## Time clock (functions/src/timeclock.ts)
Pure logic (timezones, distance, location verdict, worked minutes, shift validation) is in `timeclockCore.ts`, tested without the emulator.
- `getMyTimekeeping({orgIds})` — every org where timekeeping is on and the caller belongs (teaches a class in it or administers it), with their shifts this week — possibly none — and exact `startAt`/`endAt` ms. Orgs come from their schedules, the orgs they administer, and `orgIds` hints sent by the app from its classes (capped at 20, each verified) — so the server never reads every class a teacher owns
- `startShift({orgId, weekStart, shiftId, position})` — window (15 min early → end), membership, location; creates `timeEntries/{orgId}_{uid}_{date}_{shiftId}` and the `activeShifts/{uid}` lock
- `pauseShift` / `resumeShift` (re-checks location) / `endShift` (no position; optional `endedAt` from an offline tap, only ever shortens). Positions are checked and discarded, never stored / `setShiftNote`
- `getMyWeek({weekStart})` — the caller's own shifts for any week up to next, same shape as `getMyTimekeeping`, for their history. Orgs come from their schedules and entries that week, not current membership, so their hours stay visible after timekeeping is turned off or they leave
- `saveScheduleTemplate({orgId, template, dryRun, create?, expectedUpdatedAt?})` / `deleteScheduleTemplate({orgId, templateId, dryRun})` (`scheduleTemplates.ts`, pure logic in `scheduleTemplatesCore.ts`) — org admins only. Save validates the template (`parseTemplate`; the app's `templateProblem` mirrors its messages), checks anyone newly added is in the org (an admin, or a class owner or accepted co-teacher of one of its classes), stores it, then rewrites every affected teacher's weeks from today to the template's end (`reconcileWeek`, one transaction per teacher, 10 teachers at a time). The app sends the id even for a new template (`create: true`) so a retry doesn't make a second, and for an edit the `updatedAt` it opened: a save over someone else's newer change is refused (`failed-precondition`) unless the content is identical (a retry). While applying, the template holds `pending` (people and dates an earlier version covered that this one doesn't), removed when done, so an interrupted save is finished by saving again; at rest nothing extra is stored. Re-runnable; `dryRun` returns the same counts without writing, for the app's preview. Delete removes the template's future shifts, then the template
- `correctTimeEntry` — org admins only, reason required: sets worked from/to on a shift (or adds time for one never started), within the shift as scheduled now; keeps the teacher's record in `original` the first time; refuses a shift still running
- `closeFinishedShiftsJob` — every 5 minutes, closes entries whose `openUntil` has passed (`endedBy: 'schedule'`)
- Tests: `tests/timeclockCore.test.ts` (pure) and `tests/timeclock.test.ts` (callables against the emulator, `Date` faked)

## Health check (functions/src/health.ts)
- `health` — public `GET /health` for an uptime monitor: `{status, checks: {database, email, push, jobs}, checkedAt}`, each `ok`/`warn`/`fail`; HTTP 503 on fail. Levels only, never counts or error text. Worked out at most once a minute (in memory), Resend key checked at most every 10 minutes, `maxInstances: 1`
- Rules are pure, in `healthCore.ts`. The inputs are recorded as things happen by `systemStatus.ts`: `sendEmail`/`sendEmailBatch` (outcome + Resend's `x-resend-*-quota` headers), `notifyParentsOnHomework` (Expo outcome, plus receipt ids; `health` fetches those receipts once, ~15 min after the send, at its next refresh), `closeFinishedShiftsJob` (last run) → `system/email`, `system/push`, `system/jobs` (no client access). Recording never throws, and logs warnings, not errors, so the error-log alert stays quiet about it
- A new function that sends email or push needs nothing extra if it goes through `email.ts`; a new scheduled job should call `recordJobRun` and get a check in `healthCore.ts`
- What each fail means, and how to set up the alerts (also in a new project): `docs/monitoring.md`. ilmTrack Admin's health page reads the same docs
- Tests: `tests/healthCore.test.ts` (pure) and `tests/health.test.ts` (recorders and endpoint against the emulator)

## Environment Variables
- `RESEND_API_KEY` — Resend API key for emails. A Secret Manager secret (`defineSecret` in `email.ts`), not a `.env` value: set it with `firebase functions:secrets:set RESEND_API_KEY`. Only functions that list it in `secrets` can read it, so a new function that sends email must add `secrets: [resendApiKey]`
- `RESEND_FROM_EMAIL` — From address (default: `noreply@ilmtrack.app`)
- `ADMIN_EMAIL` — Admin notification recipient
