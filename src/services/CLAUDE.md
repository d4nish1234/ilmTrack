# src/services/

Firestore CRUD operations. One file per collection. List queries name a `classId` (teachers, school admins), a `teacherId` or `parentUserIds`, to satisfy security rules.

## class.service.ts
- `createClass(teacherId, data)` — creates class doc + adds classId to teacher's `classIds`
- `getClasses(teacherId)` / `subscribeToClasses(teacherId, ...)` — list queries with `where('teacherId', '==', teacherId)`
- `getClass(classId)` — single doc read
- `updateClass(classId, data)` / `deleteClass(classId)` — delete also deletes the class's records and the students who aren't in another class
- `getClassTeachers(classId)` — co-teachers' names from their accounts, for the class's teachers and the school's org admins
- `addAdmin(classId, email)` / `removeAdmin(classId, email)` — the callables `addCoTeacher` and `removeCoTeacher`; adding returns `accepted` or `pending`
- `transferClass(classId, toUserId)` — a school's admin makes another teacher the owner; the old one stays as a co-teacher
- `closeTeacherAccount(nextAdmins)` — a teacher's classes, co-teaching and profile, before the sign-in is deleted; a school's classes go to its admin
- `subscribeToCoTaughtClasses(uid, ...)` — `where('adminUserIds', 'array-contains', uid)`, never from `users.adminClassIds`

Show a callable's refusal with `serverMessage(err, fallback)` (`utils/serverError.ts`): the functions word theirs to be shown.

## student.service.ts
- `findChildren(classId, email)`, `enrollStudent(classId, studentId, email)`, `addStudent(classId, requestId, data, differentFrom)` — the callables in `functions/src/enrollment.ts`. `addStudent` returns `similar` (nothing saved) when it may be a child already here
- `getQuranMode(studentId, classId, student)` / `setQuranMode(studentId, classId, on)` — per student *and* class, on the enrolment; falls back to what older builds saved on the student
- `getStudents(classId)` — the class's enrolments (`enrollment.service.ts`)
- `getStudent(studentId)` — single doc read; `getStudentProfile(...)` — what the student screens show, through `getSchoolStudent` for an org admin
- `updateStudentName`, `saveParent`, `removeParent` — the callables in `functions/src/students.ts`; the only way the app changes a name or a parent
- `removeStudentFromClass(studentId, classId)` — calls `deleteStudentData`: deletes their homework + attendance in this class, and the student and parent links too when it's their only class
- `getParentNames(studentId)` — the names parents signed up with, from a callable
- `getParentUserIds(parents)` — helper: extracts accepted parent userIds
- `getInvitedTeacherIds(classId)` — helper: fetches class doc, extracts accepted admin userIds

## homework.service.ts
**Anything about one student also takes the `classId`**, because a student can be in two classes and each class sees only its own records. Pass the class the screen is on, never `student.classId`.
- `createHomework(studentId, classId, teacherId, data, parentUserIds)` — stores the parents' access
- `subscribeToRecentHomeworkAsTeacher(studentId, classId, count, ...)` / `getHomeworkPaginatedAsTeacher(studentId, classId, pageSize, lastDoc)` — for owners and co-teachers
- `getHomeworkPaginatedForParent(parentUserId, pageSize, lastDoc, studentIds?)` — parent query via `array-contains`, across all their children's classes
- `getHomeworkAssignedToday(studentId, classId, teacherId, date)` / `getRecentPendingHomeworkAsTeacher(studentId, classId, limit)`
- `subscribeToPendingHomeworkCounts(classId, ...)`
- `updateHomework(homeworkId, data)` / `deleteHomework(homeworkId)`

## attendance.service.ts
Same pattern as homework, including the `classId`:
- `createAttendance(studentId, classId, teacherId, data, parentUserIds)`
- `subscribeToRecentAttendanceAsTeacher(studentId, classId, count, ...)` / `getAttendanceBetweenAsTeacher(studentId, classId, start, end)` — recent few, and a month
- `getAttendancePaginatedForParent(parentUserId, pageSize, lastDoc, studentIds?)` (Home) / `getAttendanceBetweenForParent(parentUserId, start, end, studentIds?)` (a month) — parent queries
- `getClassAttendanceBetween(classId, start, end)` / `getClassHomeworkBetween` (homework.service) — a class's records for a date range, for reports
- **Never load a whole history.** Homework and attendance grow every year, so a query for them has a limit, a date range or a status. Lists go through `getPage` (`paging.ts`): Firestore orders and limits. Each needs a composite index in `firestore.indexes.json`, live before the app that asks; the emulator doesn't enforce them, so tests won't catch a missing one
- `getStudentAttendanceForDate(studentId, classId, date)`
- `setAttendanceForDate(studentId, classId, teacherId, date, status, parentUserIds)` / `clearAttendanceForDate(studentId, classId, date)`

## organization.service.ts
Read-only; organizations are written by ilmtrack-admin.
- `subscribeToMyOrganizations(uid, ...)` — orgs this user administers, `where('memberUserIds', 'array-contains', uid)`
- `orgTeacherIds(classes)` — owners + co-teachers of the given classes (pure helper)
- `subscribeToOrgClasses(orgId, ...)` — the school's classes, live, by name
- `getOrgTeachers(orgId, alsoInclude)` — its classes, and those teachers' names from the `getOrgPeople` callable
- `getClassRoster(classId)` — the names in one of the school's classes, for its admins
- `getPeople(orgId, uids)` — just those people (no classes query), `classNames` empty; for adding people to a list already loaded with `getOrgTeachers` (the Timekeeping screen, when a week brings in someone new)

## timekeeping.service.ts
Org admins' writes; each is a transaction setting absolute values.
- `subscribeToTimekeeping(orgId, ...)` / `setTimekeepingEnabled(orgId, enabled, uid)` — first enable creates the doc with the device timezone
- `saveLocation` / `deleteLocation` — replace the `locations[]` array
- `subscribeToOrgWeek(orgId, weekStart, ...)` — every teacher's week, keyed by teacherId
- `subscribeToTeacherWeek(orgId, teacherId, weekStart, ...)`
- `getOrgWeeks(orgId, weekStarts)` — one-time read of every schedule and time entry for those weeks (a query per week and collection, equality filters only, so no index), for the timesheet PDF
- `getTeacherWeeks(orgId, teacherIds, weekStarts)` — the same for just those people (each week's schedule by id, entries filtered by teacher); used when exporting a few people
- `saveShift` / `deleteShift` — re-check overlaps against the stored week. Saving a template's shift drops its `templateId` (that day becomes the admin's own) and records its id in `skippedTemplateShifts`, as deleting one does, so the template never re-adds that day, even after the edited shift is deleted. `updateWeek` keeps that list on every write
- `inspectWeek` / `copyWeek(orgId, teacherId, from, to, expected, uid)` — replaces the target week only if it is unchanged since `inspectWeek` (compared in a transaction by `updatedAt`); otherwise throws `WeekChangedError` so the UI asks again. Copies drop `templateId`
- `subscribeToScheduleTemplates` / `saveScheduleTemplate(orgId, draft, dryRun, version)` / `deleteScheduleTemplate(orgId, id, dryRun)` — templates are read here but written only by the Cloud Functions; `version` is `{create: true}` or the `updatedAt` the editor opened. Both calls wait up to 300 s (the server's limit, not the SDK's 70 s default). Server refusals come back as `TimekeepingError` with a message to show

## export.service.ts
`sharePdf(fileName, html, title?, { landscape, onReady }?)` — prints to a US Letter PDF, moves it to a readable name in the cache (expo-print's own is random) and opens the share sheet.

## timeclock.service.ts
The teacher's time clock. Calls the time-clock Cloud Functions; reads `timeEntries` live (`subscribeToMyEntries`, never writes). `endShift` saves the tap time in AsyncStorage when offline and `flushPendingEnd` sends it later.

## shiftLocation.service.ts
`getShiftPosition()` — foreground permission, **Precise Location required**, Location Services on, then the best reading within ~6 s. Returns a `PositionProblem` (`denied`/`blocked`/`approximate`/`services-off`/`unavailable`) instead of throwing.

## notification.service.ts
- `registerForPushNotifications()` — requests Expo push token
- `savePushToken(userId, token)` / `removePushToken(userId)` — stores on user doc
- `setupNotificationChannel()` — Android notification channel
- `addNotificationListeners(onReceived, onResponse)` — Expo notification handlers
