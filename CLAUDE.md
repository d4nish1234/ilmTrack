# IlmTrack

Expo React Native app for Islamic school teachers to manage classes, students, homework, and attendance. Parents can view their child's records.

## Tech Stack
- **Frontend**: Expo (React Native), expo-router (file-based routing), react-native-paper (UI)
- **Backend**: Firebase (Auth, Firestore, Cloud Functions v2)
- **Notifications**: Expo Push Notifications
- **Email**: Resend

## Roles
- **Teacher** (class owner): Creates classes, adds students, assigns homework, marks attendance, invites parents, invites co-teachers. Only the class owner can invite co-teachers — invited teachers cannot invite others.
- **Invited Teacher**: Another teacher given shared access to a class via admin invite. Can manage students, homework, and attendance but cannot invite other co-teachers or delete the class. Tracked via `admins[]` / `adminUserIds[]` on the class; `adminClassIds[]` on the user profile is only a hint
- **Parent**: Views linked children's homework/attendance. Linked via invite email. Tracked via `parentUserIds[]` on docs and `studentIds[]` on user profile

## The web console mirrors this app
ilmtrack-admin (`../ilmTrack-admin`) lets teachers and school admins do some of
the same things on the web (class rosters, reports, bulk student import), and
it does them the way the app does. When you change something it mirrors (how
a student is created, report maths or defaults, who may do what), update the
console too, or list the difference in its `docs/differences-from-app.md`.
Pairs to keep in step: `addStudent` (`functions/src/enrollment.ts`) ↔ `functions/src/importStudents.ts`;
`src/utils/reportUtils.ts` ↔ the console's `src/lib/reports/rows.ts`.

## Firestore Security Rules Pattern
All list queries MUST include a `where` clause that satisfies the security rule statically:
- **Teacher queries**: `where('teacherId', '==', uid)`
- **Parent queries**: `where('parentUserIds', 'array-contains', uid)`
- **A class's teachers** (owner or co-teacher) and its school's admins: `where('classId', '==', classId)`.
- `invitedTeacherIds` is gone from the code: never read or write it. Old records, and new ones made by 1.19.1, still
  carry it until phase 4 deletes it from the data (`todo.md`); the rules ignore it.

### `get()` in rules DOES work for list queries

This file used to say `get()`-based helpers only work for single-document
reads. That is **wrong**, and it matters: it is the stated justification for
denormalizing `parentUserIds` (and once `invitedTeacherIds`) onto every record.

Measured against the emulator (2026-09-26), a list query authorized purely by
`get()` on another document succeeds:

```
allow read: if request.auth.uid in
  get(/databases/$(database)/documents/classes/$(resource.data.classId)).data.adminUserIds;
```

The real constraint is the **10 document-access calls per query** limit, which
is about *distinct* paths, not result size — identical `get()`s are cached
within one evaluation:

| Distinct classes spanned by one query | Result |
| --- | --- |
| 1, 5, 9, 10 | allowed |
| 11+ | denied |

So a query scoped to one class costs **one** cached read no matter how many
documents come back, and a parent's query scoped to one child likewise. Only a
query spanning 11+ distinct classes breaks. Each `get()` is a billed read.

A query by document id (`documentId() in [...]`) is different: every document
is checked in the same request, against that limit and the 1,000-expression one.
Measured 2026-12-22: 30 students in one such query are refused even for the
class owner. Read them one by one, as `getStudentsByIds` does; the cost is the
same.

`isLinkedParent` and `isAdminOfClass` were removed from `firestore.rules`
because they read the *caller's own* user document — a privilege escalation —
not because of any list-query limitation. See `todo.md` #1.

## Key Collections
| Collection | Key Fields | Access |
|---|---|---|
| `users` | `role`, `classIds`, `studentIds`, `adminClassIds`, `emailVerified` | Own profile only, see "Who can read what" |
| `classes` | `teacherId`, `orgId?`, `admins[]`, `adminUserIds[]`, `studentCount` | Owner + invited teachers; read: the school's admins too. `admins`/`teacherId` change only in Cloud Functions |
| `enrollments` | doc id = `{studentId}_{classId}`; `studentId`, `classId`, `active`, `surahAyahMode?` | Who is in which class. Read: that class's teachers + parents. Write: Admin SDK only, except Quran Mode (`surahAyahMode`) by the class's teachers |
| `students` | `teacherId`, `classId`, `classIds[]`, `parents[]`, `parentUserIds[]` | Read: teachers of any of their classes + parents. Write: Cloud Functions only |
| `homework` | `teacherId`, `classId`, `studentId`, `parentUserIds[]` | The class's teachers + parents |
| `attendance` | `teacherId`, `classId`, `studentId`, `parentUserIds[]` | The class's teachers + parents |
| `invites` | `email`, `studentId`, `teacherId`, `status` | Cloud Functions only |
| `adminInvites` | `email`, `classId`, `status` | Read and accept: whoever has that verified email. The rest: Cloud Functions only |
| `organizations` | `name`, `members[]`, `memberUserIds[]` | Read: its admins (`memberUserIds`). Write: ilmtrack-admin only |
| `timekeeping` | doc id = `orgId`; `enabled`, `timezone`, `locations[]` | Org admins (`isOrgAdmin`) |
| `schedules` | doc id = `{orgId}_{teacherId}_{weekStart}`; `shifts[]` | Write: org admins. Read: org admins + that teacher |
| `timeEntries` | doc id = `{orgId}_{teacherId}_{date}_{shiftId}`; `status`, `segments[]`, `locationName`, `workedMinutes` | Read: that teacher + org admins. Write: time-clock Cloud Functions only |
| `activeShifts` | doc id = teacherId; the one open shift | Cloud Functions only |

## Organizations

Created and staffed in ilmtrack-admin; the app only reads them. Two separate
relationships:
- **Administers** an org: listed in `organizations/{id}.memberUserIds`. Only
  these teachers see the Organization tab.
- **Teaches in** an org: owner or co-teacher (`adminUserIds`) of a class whose
  `orgId` points at it. Grants no read of the org document. Derived by
  `orgTeacherIds()` in `organization.service.ts`, never from `adminClassIds`.

## Timekeeping

Org admins turn it on per organization, add locations, and set each
teacher's shifts week by week (Organization tab → Timekeeping).
- Shift dates/times are wall-clock strings (`'2026-10-12'`, `'16:00'`) in the
  org's timezone, never Timestamps, so copying a week across a DST change
  keeps 4 PM at 4 PM.
- A teacher's whole week is one `schedules` doc, so "copy to next week" is a
  single absolute write. Edits run in a transaction over the whole array.
- The schedule doc id is checked against its fields in the rules; that is
  also what authorizes reading a week that does not exist yet.
- Rules can't check that a scheduled teacher teaches in the org — the Cloud
  Function that starts a shift must.
- **Teachers record time** through the Time sheet (Classes screen bar). Every
  action is a callable in `functions/src/timeclock.ts`; the server sets the
  times and checks the shift, the 15-minute early-start window, membership
  (teacher of an org class *or* org admin) and location. Clients never write
  `timeEntries` — a client that could would award itself hours.
- **Location is checked, never stored.** Start and Resume send the position;
  the server measures it against the shift's location and allows or refuses.
  Refused only when outside the radius even after allowing for the reading's
  own error (`locationVerdict` in `timeclockCore.ts`), or a mock location. No
  coordinates, distance or verdict are saved, and End sends no position. Keep
  it that way: storing them would be a location history needing store
  declarations. `timeclock.test.ts` asserts nothing location-related is stored.
- **No copied fields** on shifts or entries beyond `timeEntries.locationName`,
  which is history (survives a rename or delete). Shift location names come
  from the settings via `getMyTimekeeping`; org names likewise.
- **Hours are capped** to the scheduled shift on read and on close, so a shift
  left running still counts exactly to its end. `closeFinishedShiftsJob`
  (every 5 min) finalises them via `openUntil`, a field present only on open
  entries — a single-field query, so no composite index.
- **Admin corrections** (`correctTimeEntry`): within the scheduled shift (extend
  the shift first to pay for longer), reason required, teacher's own record
  kept in `original`. Teachers see "Edited by admin" and the reason.
- **Teacher history** (Time sheet → Past weeks): one week at a time from
  `getMyWeek` plus live entries; missed shifts show as "Not started".
  `getMyWeek` still returns a week after timekeeping is turned off, but the
  app only reaches history through the bar, which an org with timekeeping
  off doesn't show.
- **Schedule templates** (`scheduleTemplates/{id}`, Timekeeping → Settings → Schedules):
  a weekly pattern between two dates for chosen people. Saving one runs
  `saveScheduleTemplate`, which writes its shifts into each person's weekly
  `schedules` docs, so nothing that reads schedules needs to know about
  templates. Template shifts carry `templateId` and an id from template, slot
  and date, so applying again is idempotent and worked hours stay linked.
  Applying never touches the past, a shift that has started or can be
  started, shifts added by hand, or a day edited or deleted by hand (both
  record the id in the week's `skippedTemplateShifts`; editing also drops
  `templateId`). If a new time has already passed today, today keeps its old
  time. Only the Cloud Functions write templates; a template stores no
  bookkeeping at rest (`pending` exists only while a save is applying).
  Templates have no name in the app (after 1.8): the server still requires
  `name`, so the app sends one made from the dates and first time
  (`templateName`) and shows the dates instead.
- **One open shift per teacher**, via `activeShifts/{uid}`. Release it only if
  it still points at the entry being closed (back-to-back shifts).
- Teachers can't read `timekeeping/{orgId}`; `getMyTimekeeping` returns their
  week per org (org timezone, enabled orgs only, including orgs where they
  have no shifts yet so the time clock is discoverable) instead.
- Location is foreground-only (`expo-location` plugin in `app.config.js`, no
  background permission). Keep it that way unless the store listings are
  updated too.

## Theme
Everything about the look lives in `src/constants/theme.ts`; screens and
components never hard-code it (`tests/theme.test.ts` fails if they do).
- **Colours by meaning:** `colors.brand` (dark indigo #2c2e78, in `src/constants/brand.json`,
  which `app.config.js` also reads: the header bar, selected tab, splash),
  `primary` (Young Momins' indigo #3b3e9e: everything you tap or that's selected:
  buttons, links, chips, toggles, date and time fields; Paper's primary
  too), `info` (teal: a state, not an action: assigned, excused, on shift,
  ready), `text` / `textSecondary` / `textDisabled`, `background` (white;
  Young Momins' cream is noted beside it) / `card` (raised: cards, inputs,
  menus, pop-ups, sheets) / `surface` / `border` / `divider`, `success` /
  `warning` / `danger` (each with a `…Soft` fill), `star`, `scrim`. One
  shade per meaning. Paper's purple MD3 defaults are mapped to these.
- **Headings** (`typography.display`, `h1`–`h3`) use Young Momins' serif:
  Iowan Old Style on iOS, the phone's serif on Android (as on the site; the
  font is Apple's and can't be shipped). Everything else is the system font.
- **Status colours:** `statusColor(status)` / `statusSoftColor(status)` for
  attendance and homework; don't write another switch.
- **Type scale:** `<Text variant={typography.h2}>` (display, h1–h5,
  bodyLarge, body, caption, label…), never a Paper variant name. Outside a
  Paper Text, `fontSize.*` and `fontWeight.*`.
- **Shape and space:** `radius.*` (8 is the default for buttons and cards;
  circles use half their size), `spacing.*`.
- **Headers:** spread `headerOptions` (`components/common/header.tsx`) into a stack's `screenOptions`, and add header buttons with `headerButtons()`, never `headerLeft` / `headerRight` directly; a ⋮ menu there is `HeaderMenu`, never a Paper `Menu` around the button (see "Headers" in `app/(teacher)/CLAUDE.md`).
- **One component per job** (`src/components/common` unless noted):
  `HomeworkCard` / `HomeworkRow` (`components/homework`) for every homework
  shown in a list, teacher or parent (which one: see "Lists, forms and section
  titles"), `Button` (never Paper's directly), `AddButton` (the round floating +), `SearchList` with `PickRow` for every long list to pick from (see "Long lists to pick from"; build people with `toPickable`), `SearchField` for every search box (never Paper's `Searchbar`; same size as the class dropdown, `control` in `constants/theme`), `Tappable` for anything tappable that
  isn't a button, list row or chip (never `TouchableOpacity`), `DateField` and
  `TimeField` (`components/timekeeping`) for every date and time (on iOS a
  `PickerSheet`: the calendar or time wheel in a bottom sheet with Confirm /
  Cancel; on Android the system dialog, whose colour comes from
  `plugins/withAndroidAccent.js`, as do alert buttons), `FormError` with
  `useFormError(watch)` for the error from submitting a form (inline above the
  main button, stays until a field changes; a snackbar is easy to miss and
  times out). A submit error about one field goes on that field instead
  (react-hook-form's `setError`), so it looks like the field's own validation;
  for auth errors `showAuthError(err, flow, setError, setFormError)`
  (`utils/authErrors.ts`) decides, and sign-in and reset password never reveal
  whether an email has an account. `AppSnackbar` for
  confirmations and other messages (not a one-button alert; it rises above the
  keyboard by itself; in a sheet presented as a modal pass
  `wrapInPortal={false}`, or the sheet hides it; inside a pop-up keep an
  alert, which shows above it),
  `HelpSheet` / `HelpLink`, `useUnsavedChanges`. Teacher and parent share
  `SettingsScreen` and `HelpAndSupportScreen` (`components/settings`); their
  routes pass only what differs.
- `colors` is a plain object, so `StyleSheet.create` can use it;
  `useAppTheme()` gives the same values through Paper's theme (its
  `primary`, `secondary`, `error` and the time clock's tones come from
  `colors`).
- The PDF builders (`utils/reportUtils.ts`, `utils/timesheetExport.ts`,
  `utils/timekeepingReports.ts`) have
  their own CSS and are exempt.

## Lists, forms and section titles
**These are Danish's design decisions. Check every new or changed screen
against them.** If a request goes against one, or two of them pull in different
directions, say so before building: name the rule, say what would become
inconsistent, and recommend either following it or changing it everywhere. If
Danish changes a rule, update it here in the same change, along with the other
screens it covers (or list those in `todo.md`).

- **Cards are for a list whose items have actions of their own:** a student on
  the Classes tab (attendance, homework, evaluate), a homework
  with its ⋮ menu. One card per item, on a grey page
  (`colors.surface`), with a thin border, never a shadow (`StudentRow`,
  `HomeworkCard`, Paper's `Card mode="outlined"`). A parent's Homework tab uses
  the same cards.
- **Attendance is the exception:** plain rows a month at a time
  (`AttendanceRow` under `MonthPager`), though a teacher's have a ⋮ menu. A
  record is one line, and a month reads better as a list (Danish, 2026-12-30).
- **A week or a month at a time** is always `DatePager`
  (`components/timekeeping`; `MonthPager` for a month of attendance), at the top
  of the page. Never build another date bar (Danish, 2026-12-30). On Past Weeks,
  Timekeeping, a teacher's week and every View All Attendance:
  - **`<` and `>`** move one week or month.
  - **The dates** say "This week" / "This month" under them, or "Tap for this
    week" / "Tap for this month" on any other; a tap goes back to the current
    one. No separate button for that.
  - **The calendar icon**, right of the dates, opens the calendar. Any day
    picked shows the week or month it is in.
  - **Looking back only** (attendance, Past Weeks): `>` and the calendar stop at
    the current one. Schedules can go ahead.
  - With nothing to show, say which month or week is empty.
  - Picking one date in a form is `DateField` / `useDatePicker`, not this.
- **A second page inside a sheet** (Past Weeks) goes back with the header's `<`
  (`HeaderBack`) and Android's back button. No Back button in the page; the X
  still closes the whole sheet.
- **The line between items is `Rows`' job, on every list:** between two items
  only, never above the first or below the last, so no line under a section's
  title either. Rows never draw their own. In a `FlatList`:
  `ItemSeparatorComponent={Divider}`. No lines between sections: their titles
  are enough.
- **A long list to pick from** (people, classes, students): `SearchList`, not
  cards. See below.
- **Everything else** (forms, student details, reports, a parent's Home, Help):
  a full white page (`colors.background`), no cards. `Section`s, holding fields
  or `Rows` of `Row` and `AddRow`, with a `Note` to explain. A row that opens
  something, or has one button such as Evaluate, is still a row.
- **One homework looks the same everywhere:** `HomeworkCard` in full lists,
  `HomeworkRow` in short "recent" ones (student details, a parent's Home), with
  its round buttons (`EvaluateButton`, the Quran book) centred at the right as
  on a Classes row, and the title in regular weight: under a section's title,
  only that is bold.
- **A report's preview** is `ReportPreview`: the blue header with the report's
  title, the class or school under it, and the X (no Close button too); the dates
  below, and Export PDF at the bottom.
- **A tab always opens on its first screen** (`popToTopOnBlur` in both tab
  layouts), so nothing should count on a tab keeping its place.
- **Settings and the timekeeping screens** keep their plain edge-to-edge rows
  on white, by choice; don't card them.
- **Every section title is `SectionHeading`** (`Section` uses it; `inset`
  above edge-to-edge rows). Something permanent goes in `DangerZone`, last.
- No `edges={['bottom']}` on a tab's screen: the tab bar or `SheetFooter`
  already takes that space, and it leaves an empty strip above the bar.

- **Button words are in capitals:** Add Location, Save Changes, Copy to Next
  Week; on alerts' buttons and menus too. Questions, sentences, links ("How
  ilmTrack works") and chips stay as they are.
- **Dates for a report or export** are From and To (`DateField`), with no quick
  choices such as "Last month": kept simple on purpose.

`tests/theme.test.ts` checks the titles and the lines between items.

### Long lists to pick from
Whenever a screen can hold a lot of things and the point is to pick one (or
several), use `SearchList` with `PickRow`s (`components/common`): a white page,
a search box that stays at the top, then edge-to-edge rows with a line between
them. Choose People is the model.
- `pick` says what a tap does: `many` ticks a box, `one` fills a circle, `open`
  shows a `>` and goes there. Only where people are ticked is there a count
  ("3 of 12 chosen") with Select All, through `header`.
- Say how many there are in the search box: "Search 12 students...".
- Something that can't be picked stays in the list, greyed (`disabled`), with the
  reason as its `detail` ("Already in this class"). If nothing can be picked, say
  so and make the main button the next useful step, not a grey one.
- `textOf` is what the search looks in: include what the row shows (a class's
  teacher, a person's email). Words match in any order (`utils/search.ts`).
- Used by Choose People, Class Owner, and the organization's Classes and a
  class's students. The Classes tab isn't one: its cards have buttons of their
  own. A short list on a plain page is a `Section`.

## Skeletons
Rows whose data comes from a Cloud Function can wait a second or more, so hold
their place with grey bars rather than a blank or a spinner: `Row` with a
null `title` (and `detail`), a `SearchList` with `items` null, or `Skeleton` for anything
else. Keep "not loaded" (null) apart from "none" (an empty list), so a screen
never says "No homework yet" while it's still loading.

## Status words
Since 1.19. One set of words on every screen, in the app and the console.
**Only the words shown change; never the stored values**, which older apps,
the rules and the Cloud Functions read.

| Stored | Shown | Colour |
|---|---|---|
| parent or co-teacher `inviteStatus: 'accepted'` | **Signed up** | success |
| `inviteStatus: 'pending'` (or `'sent'`) | **Invited** | warning |
| attendance `present` / `absent` / `late` / `excused` | **Present / Absent / Late / Excused** | `statusColor` |
| homework `assigned` / `completed` / `incomplete` / `late` | **Assigned / Completed / Incomplete / Late** | `statusColor` |

- Never print a stored status on a screen, and never write "Accepted",
  "Pending" or "Joined" for a person.
- The label is `StatusLabel` (`components/common`), its words come from
  `utils/statusText.ts` and its colours from `statusSoftColor` and
  `statusTextColor`, so a new status is added in one place.
- **A person's row** is the name with the email under it, then the label. Show
  the name from their own account once they've signed up. A co-teacher who
  hasn't has no name yet: show the email alone.
- **A row gets a > only if tapping it opens something.** Parents and
  co-teachers both do: tapping one opens a sheet, and so does Add Parent or Add
  Teacher. Never a ✕ or swipe to remove on the row itself.
- **The sheet saves by itself** and closes; Save on the screen under it covers
  only that screen's own fields. Remove is inside the sheet, says what the
  person loses, and asks first. Full height where there are several fields
  (parent, `sheetOptions`), half height where there aren't (teacher,
  `shortSheetOptions`).

## Parents' names
Since 1.19. The same rule wherever a parent is **added or shown**, in the app
and the console. There are two names: the one a teacher typed (on the
student's `parents` entry) and the one on the parent's own account (`users`).

| The parent | Name shown | When adding them |
|---|---|---|
| **Signed up** | the one on their account | shown, not editable: it's theirs to change, in Settings |
| **Invited, not signed up yet** | the one a teacher typed | filled in, editable |
| **No child here this teacher can see** (even if they have an account) | n/a | empty, for the teacher to type; their own name shows once they accept |

- **Adding: email first, then the name.** `useParentLookup` (`src/hooks`) looks
  the email up with `findChildren`, and `ParentName` (`components/classes`)
  shows the name or the fields. A changed email is a different person, so it
  is looked up again. Used by both parents in Add Student and by the Add/Edit
  Parent sheet; a new place to add a parent uses them too.
- **Showing:** `getStudentProfile` (app), `getSchoolStudent` (org admins) and
  the console's `getClassStudents` swap in the account's name. Never print
  `parents[].firstName` straight from a student for someone with a `userId`.
- **Never tell a teacher that an email has an account** when it has no child
  they can see, nor whose it is: anyone could turn emails into names.
- The typed name stays stored as it was. It is the fallback if the account is
  deleted.

## The keyboard never covers a button
On every screen, sheet and pop-up with something to type in, the main button
stays in view above the keyboard, and so does the field being typed in.
Checked by "keyboard" in `tests/navigationConventions.test.ts`; follow the
pattern rather than loosening it. Three cases:
- **Buttons pinned to the bottom, short form:** `SheetFooter` inside
  `KeyboardAvoidingView` from `react-native-keyboard-controller` (never React
  Native's own, which ignores the header's height), with `behavior="padding"`
  and `automaticOffset`. Models: Create Class, Choose People.
- **Buttons pinned to the bottom, and a field can sit low on the screen:**
  `KeyboardAwareScrollView` with a `bottomOffset` about the footer's height
  (96; 128 where a message can show above the button), then
  `<KeyboardStickyView><SheetFooter>…</SheetFooter></KeyboardStickyView>`.
  Models: Add Homework, Edit Shift.
- **Pop-ups:** `FormPopup` (`components/common`), never Paper's `Modal`
  directly. It centres above the keyboard; pass the buttons as `footer` so
  they stay put while the rest scrolls. Models: Settings' Edit Name and Delete
  Account.

`SheetFooter` takes the home-indicator space itself, so its SafeAreaView uses
`edges={[]}`. Try a new screen with the on-screen keyboard open (in the
simulator, I/O > Keyboard > Toggle Software Keyboard).

## Edit screens
Screens that edit data hide the tab bar, pin Save to the bottom, disabled until
something has changed, have no Cancel (back is cancel, and asks
Keep Editing / Discard / Save in a native alert, `useUnsavedChanges`,
when there are changes), and keep Delete at the end of the form. Details in `app/(teacher)/CLAUDE.md` ("Edit
screens"); follow it for every new or reworked edit screen.

## Forms: required fields and the main button
Every form, in every role (sign in and sign up too), works the same way:
- **Required fields say so with a `*`** in their label (`"First Name *"`);
  optional ones keep `(Optional)`.
- **The main button is never hidden, only disabled.** It stays disabled
  until every required field is filled in, and on an edit screen until
  something has changed too. People look for the button; a missing one
  looks broken. Problems that block saving show above it while they last.
  The only time it goes away is once the save is done and the screen is
  leaving.
- **"Filled in" means trimmed text**: spaces alone don't count. Work it out
  with `useWatch` (not `watch`, which the React Compiler can't optimise).
  Values the app fills in for the person (a parent email carried forward, a
  name from an existing account) count.
- **A field is checked when the person leaves it**: `mode: 'onTouched'` on
  `useForm`. An empty required field or a badly typed email shows its message
  then, and it updates as they type until it's fixed. A field not touched
  yet stays quiet, so a form never opens covered in red.
- **Keep the schema's checks** (`.trim().required(...)`, `.email(...)`):
  they still guard the save, and give the messages above.
- **Every email field adds `.matches(...emailMatches)`** after `.email()`
  (`utils/email.ts`): yup alone accepts `name@school`, with no dot in the
  domain. Two parents of one student can't share an email; the second one
  says so.
- **The leave-with-changes alert** (`useUnsavedChanges`) offers Save only
  when the button would be enabled; leave `save` out otherwise.
- **A form that opens complete** (Add Attendance, a new shift) is enabled
  from the start.
- A form outside react-hook-form (the Settings name editor) does the same
  by hand: an `onBlur` touched flag, a `HelperText` error, and the disabled
  button.

## Usage events
For the console's Activity page (super-admins only): what people open,
start, save and give up on, which records alone can't show.
- **Every new feature considers its events.** When building or reworking a
  feature, decide what would show whether people use it and where they get
  stuck: usually opening it, and started / saved / discarded for its form.
  Add them in the same change (name in `utils/events.ts` and the rules), or
  say in the hand-over why none are needed. Keep it to a few that answer a
  real question; not every tap.
- **The rules ship ahead of the app.** Deploy the `events` rules (`firebase
  deploy --only firestore:rules`) as soon as a name is added: older builds
  never send it, so it changes nothing for them, and the new build's events
  are accepted from its first day. Without them, its events are refused
  (harmlessly: nothing waits for them).
- `logEvent(name, { form?, classId?, orgId? })` (`services/event.service.ts`)
  writes to `events`. Fire and forget: never awaited, never throws, waits
  for the saved sign-in, does nothing signed out.
- **Names are a fixed list** in `utils/events.ts`, repeated by hand in
  `firestore.rules` (`tests/events.test.ts` fails if they drift). Adding one
  means changing both, and it only counts from the build that ships it.
- **Nothing typed by anyone** goes in an event: the rules allow only
  `uid`, `name`, `at` (server time), `platform`, `appVersion`, and the ids.
  No role or org copied in: the console works them out from the user and
  the class. Clients can't read, change or delete events.
- **Deleting an account anonymises its events** (`functions/src/events.ts`,
  on the `users/{uid}` delete both delete flows do): the `uid` is removed,
  the event kept, so past counts stay as they happened. An event with no
  `uid` is from a deleted account.
- **Forms** (`add_homework`, `evaluate`, `add_attendance`, `add_student`,
  `create_class`, `add_shift`, `edit_shift`): pass `{ form, classId }` as
  `useUnsavedChanges`'s third argument, which records `form_started` at the
  first change (on opening, with `opensComplete`) and `form_discarded` on
  Discard; the form calls `logEvent('form_saved', ...)` when its save
  succeeds. Started but neither saved nor discarded means it was closed
  some other way or the app was left. Evaluate has no guard: started at the
  first star, saved per homework marked. The student's homework list's
  Evaluate pop-up counts as `evaluate` too: opening it starts, Save saves,
  Cancel discards.
- **Others:** `homework_viewed` (parent Homework tab, on focus),
  `notification_opened` (root layout's tap listener), `quran_link_opened`
  (`QuranLinkButton`), `timesheet_opened`, `timekeeping_opened` (on focus).
- **Not counted, on purpose:** errors and crashes, and time clock refusals
  (that would store a location verdict; see "Location is checked, never
  stored").
- Declared as "product interaction" (App Store) / "app interactions" (Play),
  linked to the user, and in the privacy policy.

## Project Structure
```
app/              # Expo Router screens (file-based routing)
  (auth)/         # Login, signup, verify-email, forgot-password
  (teacher)/      # Teacher dashboard, classes, students, homework, attendance
  (parent)/       # Parent dashboard, homework list, attendance list
src/
  services/       # Firestore CRUD operations (one per collection)
  contexts/       # React contexts (Auth, ChildFilter, SelectedClass)
  types/          # TypeScript interfaces
  utils/          # Helpers (statusText, serverError, storage, authErrors)
  components/     # Shared UI components
  config/         # Firebase config
functions/        # Firebase Cloud Functions (notifications, invite processing)
firestore.rules   # Security rules
tests/            # Firestore rules unit tests (vitest + emulator)
```

## File names
One style per kind of file, checked by `tests/fileNames.test.ts`:
- **Screens in `app/`: kebab-case** (`forgot-password.tsx`, `how-it-works.tsx`),
  because expo-router turns them into links (`/how-it-works`). `_layout`,
  `index` and `[param]` are expo-router's own.
- **Components and contexts: PascalCase**, named after what they export
  (`HelpSheet.tsx`, `AuthContext.tsx`). A file in `components/` that exports
  functions rather than a component is camelCase (`header.tsx`, `tabIcon.tsx`).
- **Everything else in `src/`, `functions/src/` and `tests/`: camelCase**,
  with the kind as a suffix where the folder uses one (`class.service.ts`,
  `user.types.ts`, `reportUtils.test.ts`). Hooks start with `use`.
- **Shell and node scripts in `scripts/`: kebab-case** (`seed-demo.mjs`), like
  the npm scripts that run them.

## Access control (post-2026-09-26)

`firestore.rules` decides access **only from the document being accessed** —
never from the caller's own user profile. `users/{uid}.adminClassIds` and
`studentIds` are UI hints with no security meaning; writing them grants nothing.

- **Teachers** — `classes/{id}.adminUserIds` (owner + accepted co-teachers),
  maintained by the `syncClassAdminUserIds` trigger. Never write it from the
  app; the trigger derives it from `admins[]` on every class write, which is
  why older app builds keep working.
- **Records** — teachers through the class; parents through `parentUserIds` on each document.
- **A student can be in several classes.** `enrollments` decides it.
  `students.classIds`, `classId` and `teacherId` are worked
  out from it by `syncStudentClasses` (`functions/src/studentClasses.ts`) on
  every enrolment write and whenever a class's owner changes. Clients can't
  write students at all, and can file homework or attendance only for a student of one.
- **One child, one record inside a school.** Adding a student goes through
  Cloud Functions (`functions/src/enrollment.ts`): look up by a parent's email,
  enrol the child who is already there, and ask "same child?" when a new name
  is close to one. Offered: children in a class you teach or in the same
  school. Never a child who is also at a different school, and nothing hints
  that one exists. Never copy a student, never merge without asking, and never
  look people up by email from the app.
- **A class's list comes from `enrollments`** (`subscribeToEnrolledStudents`,
  `getStudentsInClass`), never from `students.classId`, which names one class.
- **Records belong to a class, not just a student.** Ask for homework or
  attendance by student *and* class. Deleting a student or a class deletes
  only that class's records when the student is in another one.
- A co-teacher may update a class but not its `teacherId`, `admins` or
  `adminUserIds`.

### Who can read what (since 1.18)

- **No client reads another person's `users` document, an invite, or a class
  that isn't theirs**, and none looks anyone up by email. A screen that needs
  a name calls a function that checks why the caller may see it and returns
  only what is shown: `getOrgPeople`, `getParentNames` and `getClassTeachers`
  (`functions/src/people.ts`), `findChildren` (`functions/src/enrollment.ts`),
  `getSchoolStudent` (`functions/src/students.ts`).
- **Org admins see every student at their school** (since 1.19): details,
  homework and attendance, read only. They can change a name or a parent and
  remove a student from a class, but never write homework or attendance.
- **A student's name and parents change only in `functions/src/students.ts`**
  (`updateStudentName`, `saveParent`, `removeParent`), for the class's teachers
  and the school's org admins. The rules still let a teacher's older app write
  them directly.
- **Who teaches a class changes only in `functions/src/classTeachers.ts`**:
  `addCoTeacher`, `removeCoTeacher`, `transferClass`. An email counts as a
  teacher's account only once it is verified; until then the invite is pending.
- **A school's class (`orgId`) belongs to the school.** Its admin changes
  its owner (Organization > Classes > the class > Edit Class > Class Owner);
  the students, records and co-teachers stay, and the old owner co-teaches. Only its admins can delete it (`deleteClassData`).
  When its teacher deletes their account, it goes to the school's admin.
- **Deleting an account is never refused because of a class** (App Store
  5.1.1(v) and Google Play require it). A school's only admin picks the next
  one in the same confirmation, so a school always has one.

## Running locally

Local Firebase (Auth, Firestore, Cloud Functions, with `firestore.rules`) and
a made-up demo school, for development, demos and screen recordings.
ilmtrack-admin connects to the same emulators (`npm run dev:local` there).

```bash
npm run emulators        # terminal 1. Emulator UI: http://127.0.0.1:4200
npm run emulators:seed   # wipe the local data and load the demo school
npm run start:local      # the app, connected to the emulators (Metro on 8082)
npm run start:prod       # the app on production data (Metro on 8082)
```

- **Own ports, so other projects' emulators can run alongside:** Auth 9299,
  Firestore 8280, Functions 5201, UI 4200, hub 4402, logging 4502, Firestore websocket 9150,
  Eventarc 9300, Tasks 9499 (set in
  `firebase.json`), and Metro 8082 (in `package.json`). 313 Tribe uses Metro 8081 and
  Cousin Crew 8084, with the same command names. The ports are also written
  in `src/config/firebase.ts`, `scripts/seed-demo.mjs`, the tests (`tests/`,
  `functions/tests/`), and ilmtrack-admin (`src/lib/firebase-admin.ts`,
  `firebase-client.ts`, `scripts/`, `tests/`). Change them all together.
- **A second set beside the usual one** (for UI testing while `npm run
  emulators` is in use): start it from a copy of `firebase.json` with other
  ports, and seed it with `SEED_FIRESTORE_PORT=8380 SEED_AUTH_PORT=9699 npm run
  emulators:seed`. Don't copy the seed script.
- **Project `demo-ilmtrack`, never production.** `.firebaserc` defaults to
  production, so `scripts/emulators.sh` always passes `--project
  demo-ilmtrack`. A `demo-` project has no cloud side: anything not emulated
  fails rather than reaching prod. `seed-demo.mjs` refuses any other id.
- **Email is blanked by `functions/.env.local`** (gitignored). The real Resend
  key is a Secret Manager secret in production, not in `functions/.env`; the
  emulator runs on `demo-ilmtrack`, which has no Secret Manager, so the secret
  never loads and `.env.local`'s blank `RESEND_API_KEY` stands. `sendEmail`
  returns early when the key is empty. `firebase deploy` never reads
  `.env.local`. `emulators.sh` refuses to start if the file is missing. Never
  create `functions/.secret.local` with a real key: the emulator would use it.
- **`npm run start:local` sets the emulator flag and project id on the command line**,
  not in `.env`. Expo never overrides a variable already set, and EAS builds
  take theirs from `eas.json`/EAS secrets (local `.env` is gitignored, so it is
  not uploaded either). Never put `EXPO_PUBLIC_USE_EMULATOR` in `.env` or
  `eas.json`: a build carrying it would point every user at `127.0.0.1`.
  Metro caches inlined env values, so `npm run start:local` passes `--clear`, and so does
  `npm run start:prod`. `npm run ios`/`android` use production when they start
  Metro themselves.
- **Demo accounts**, all password `demo1234`, all on `example.com`:
  `maryam.siddiqui@` (org owner, also teaches), `yusuf.rahman@`,
  `aisha.karim@`, `ibrahim.hassan@` (teachers), `sana.malik@` (tutor, no
  org), `omar.ahmed@` (parent of two). A second school, Crescent Quran
  Institute, has easy-to-remember logins: `orgadmin@` (org owner, also
  teaches), `teacher@` (Hifz class, Quran Mode homework), `teacher1@` and
  `parent@` (three children). `admin@` is the console super-admin, which is
  why the org admin is `orgadmin@`. The seed prints the full cast.
- **Timekeeping is seeded** in the machine's timezone: four past weeks of
  shifts with finished entries (a few missed), this week and next. The shift
  location is the iOS Simulator's default (Features > Location > Apple), so
  Start shift passes the location check there.
- **A physical phone** needs your Mac's LAN IP: run with
  `EXPO_PUBLIC_EMULATOR_HOST=192.168.x.x npm run start:local`. `firebase.json`
  already binds the emulators to `0.0.0.0`.
- **The seed writes fixtures, not features.** It writes documents in the
  shapes the app and functions produce; everything you do afterwards runs
  through the real app and functions. With functions running, the seed's
  writes fire the real triggers (invite emails, enrollment backfill,
  `syncClassAdminUserIds`). `closeFinishedShiftsJob` is a schedule, which the
  emulator does not run.
- Data is saved to `.emulator-data/` (gitignored) on Ctrl+C and reloaded on
  the next start. Requires Java 21+; the script finds one via
  `/usr/libexec/java_home`.

## Monitoring

`GET /health` (`functions/src/health.ts`) says whether email, push, the shift
job and the database are working: `ok`/`warn`/`fail` per part, 503 on fail,
nothing else public. Google Cloud Monitoring watches it and emails on a fail
(every 4 hours while it lasts) or a warn (once a day). What each fail means,
what to do: `docs/monitoring.md`. The checks and alerts are code, in
`scripts/setup-monitoring.mjs` (`npm run monitoring:setup`), which is safe to
re-run and works for a new project. Change a setting there, not in the
console, or the next run puts it back. Change a threshold in `healthCore.ts`
and that doc together.

## Releases

**When asked to "push a release", ask whether `version` should be bumped before
doing anything else** — it is the one number that is not automatic, and the
version gate depends on it.

### What to bump, and what to leave alone

`eas.json` sets `cli.appVersionSource: "remote"`, so EAS keeps the build
counters on its servers and the production profile has `autoIncrement: true`.

| Field | Where | Who bumps it |
| --- | --- | --- |
| `version` (e.g. `1.15.1`) | `app.config.js` | **You, by hand.** User-facing, and what `VersionGate` compares |
| `ios.buildNumber` | remote (EAS) | EAS, automatically |
| `android.versionCode` | remote (EAS) | EAS, automatically |

The `buildNumber: '5'` and `versionCode: 3` still sitting in `app.config.js`
are **ignored**: EAS is far past them (iOS **35+** / Android **27+** as of December 2026). EAS itself
warns they should be deleted from the config. They are not the version to bump;
editing them does nothing. Verify anytime with:

```bash
npx eas-cli build:version:get --platform ios
```

Bump `version` when the release changes what users get. Only `version` matters
to the gate, so a release you may later want to require must have a higher
`version` than its predecessor.

**`version` is MAJOR.MINOR.PATCH.** Pick the part by what the release holds:

- **Patch** (`1.15.0` → `1.15.1`): fixes and small polish only, nothing new
  for users to learn. Most releases.
- **Minor** (`1.15.1` → `1.16.0`): a new feature or screen users will notice.
- **Major** (`1.x` → `2.0.0`): a big change in how the app works. The user
  decides this one.

If unsure which, ask. Older two-part versions (`1.14`, `1.15`) compare as
`.0` (`compareVersions` in `src/utils/appVersion.ts`), so the gate keeps
working across the switch.

### The version gate

`VersionGate` (`src/components/VersionGate.tsx`, mounted above `AuthProvider`)
reads `config/app.minSupportedVersion` from Firestore and blocks builds below
it. It compares against `Constants.expoConfig?.version` — the `version` field
above.

Set the minimum from ilmtrack-admin, **not** in a release:

```bash
npm run min-version              # show current
npm run min-version -- 1.4       # block anything below 1.4
npm run min-version -- --clear   # block nobody
```

**Order matters: ship first, raise the minimum after.** Raising it before the
new build is live and propagated locks users out with nothing to update to.

The gate fails open everywhere — unreadable config, missing field, timeout,
unparseable version. A config mistake must never brick every install.

### There is no OTA

`expo-updates` is deliberately not installed (see `todo.md`), so **every** JS
change needs a store build and review. There is no way to hotfix. Factor the
review turnaround into anything time-sensitive.

### Store builds are built locally

**"Prod build", "store build" or "release build" means a local build** on this
Mac with `eas build --local`, not an EAS cloud build, unless the user says cloud.

```bash
npm run build:ios       # → builds/ilmtrack-<version>-<date>-<time>.ipa
npm run build:android   # → builds/ilmtrack-<version>-<date>-<time>.aab
```

Always build through `scripts/build-store.sh` (what those run), never a bare
`eas build --local`:

- **A local build copies the project as git sees it**, so gitignored `.env`
  and `google-services.json` are left behind, and EAS "Secret" variables (all
  of ours) are never sent to local builds. A bare `eas build --local` therefore
  ships with **no Firebase config at all**. The script loads `.env` into the
  environment, points `GOOGLE_SERVICES_JSON` at the local file, and refuses to
  run unless `.env` is on the production project (`ilmtrack-f6c8c`).
- **It checks the result:** it unzips the build and looks for the production
  project id in the JS bundle. If it is missing, the file is renamed
  `*.BROKEN`; never upload that.
- The production profile in `eas.json` must have **no `env` block**: values
  there win over the environment (the old `"@EXPO_PUBLIC_…"` entries would go
  into the bundle as literal text).
- **Android** needs `JAVA_HOME` on JDK 17 (React Native's recommendation; the
  Firebase emulators use 21 separately) and `ANDROID_HOME` set. No emulator is
  needed.
- **One build at a time.** iOS builds share the signing profiles in
  `~/Library/MobileDevice`; the script refuses to start while another local
  EAS build runs. Stopping `eas build` doesn't always stop the Xcode or Gradle
  processes under it: check `pgrep -fl "xcodebuild|gradlew"` (an idle
  `GradleDaemon` is fine).
- **Only the last two builds per platform are kept.** After a good build, the
  script moves older `.ipa` / `.aab` files (and any `.BROKEN` ones) to the
  macOS Trash, so they can still be recovered from there.
- `builds/` is gitignored. Build numbers still go up on EAS for every build,
  local and failed ones too, so gaps are normal.
- **Uploads are by hand:** the `.ipa` goes into Apple's Transporter app, and the
  `.aab` goes to Play Console → Test and release → Create new release. Not
  `eas submit`.

### Checklist

1. Ask whether `version` needs bumping; bump it in `app.config.js`
2. `npx vitest run` (needs the Firestore emulator)
3. Local builds, iOS then Android (above)
4. User uploads the `.ipa` and `.aab` by hand
5. Wait for review, release, and real propagation
6. Only then, if old builds must be cut off: `npm run min-version -- <version>`

## Common Gotchas
- A text field with a floating `label` goes through `Input` (`components/common`). If it has to be Paper's `TextInput` directly and also has a `placeholder`, spread `usePlaceholderAfterLabel(placeholder)` into it, as `ShiftSheet` does. Paper shows the placeholder 50ms after focus, while the label is still moving up, so the hint appears before the animation finishes. Use a placeholder only for a real hint (`e.g., Math 101`), never to repeat the label.
- A screen whose form is centred vertically (sign in, sign up, reset password) scrolls in `KeyboardAwareScrollView` (react-native-keyboard-controller), not `KeyboardAvoidingView`. The avoiding view shrinks the screen when the keyboard opens, so the centred form jumps up while the field's label is still animating; the aware scroll view leaves the layout alone and only scrolls, in step with the keyboard, if the field would be covered.
- `orderBy` removed from Firestore queries to avoid composite indexes; sorting is done client-side
- When creating student/homework/attendance docs, always include `parentUserIds`
- `homework`/`attendance` store `teacherId` = **the creator**, but `students` store the **class owner** (`add.tsx` fetches it deliberately). Any backfill that filters on `teacherId == classOwner` therefore silently misses everything a co-teacher authored — this caused 243 unreachable records; see `todo.md` #6. Filter on `classId` alone.
- Cloud Functions handle invite acceptance (student doc updates, backfilling access arrays)
- `emailVerified` field on user doc is stamped by client on first verified login; Cloud Function watches for this transition
