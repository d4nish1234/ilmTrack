# app/(parent)/

Parent screens. Bottom tab layout: Home, Homework, Attendance, Settings.

All data queries use `where('parentUserIds', 'array-contains', user.uid)` — NOT `where('studentId', 'in', ...)`.

## Screens
- **index.tsx** — Dashboard. Fetches students by individual `getDoc` calls using `user.studentIds[]`. Shows recent homework and attendance summaries. The newest five of each come from the same paged queries as the two tabs (`getHomeworkPaginatedForParent`, `getAttendancePaginatedForParent`).
- **homework.tsx** — Full homework list with pagination. Uses `getHomeworkPaginatedForParent(user.uid, pageSize, lastDoc)`. Supports child filter. Pull-to-refresh calls `checkForNewInvites()`.
- **attendance.tsx** — Full attendance list with pagination. Uses `getAttendancePaginatedForParent(user.uid, pageSize, lastDoc)`. Same child filter and refresh pattern.
- **settings/index.tsx** — The shared `SettingsScreen` (`components/settings`): profile and edit name, change password, notifications, help, sign out, delete account. This route only loads what deleting the account would remove (the children it can see) and passes its role's wording.
- **settings/help.tsx** — The shared `HelpAndSupportScreen` (`components/settings`) with this role's getting-started steps and FAQs, pushed from Settings. Not a hidden tab: since expo-router 58, focusing a tab hidden with `href: null` redirects to the first tab.

## Data flow
1. Parent signs up/logs in → `acceptPendingInvites` runs in AuthContext
2. Invite doc gets `status: 'accepted'` + `parentId` → Cloud Function (`onInviteAccepted`) updates student doc's `parentUserIds` and backfills homework/attendance docs
3. Parent's `studentIds` on user profile lets them fetch student docs by ID
4. `parentUserIds` on homework/attendance docs lets them query via `array-contains`
