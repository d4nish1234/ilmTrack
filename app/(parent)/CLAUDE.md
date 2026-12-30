# app/(parent)/

Parent screens. Bottom tab layout: Home, Homework, Attendance, Settings.

All data queries use `where('parentUserIds', 'array-contains', user.uid)` — never `where('studentId', 'in', ...)` alone, which the rules refuse.

## Screens
- **index.tsx** — Dashboard. Fetches students by individual `getDoc` calls using `user.studentIds[]`. Shows recent homework and attendance summaries. The newest five of each come from the same paged queries as the two tabs (`getHomeworkPaginatedForParent`, `getAttendancePaginatedForParent`).
- **homework.tsx**, **attendance.tsx** — The full lists, both on `useParentRecords` (`src/hooks`): homework ten at a time with Load More, attendance a month at a time (`MonthPager`, passed as the hook's `period`); children, child filter, refresh (which also calls `checkForNewInvites()`). Choosing a child asks the database for that child's records (`studentId in`, on top of `parentUserIds`); never filter the loaded pages instead, they may hold none of that child's. One child can have a record per class (`src/utils/children.ts`).
- **settings/index.tsx** — The shared `SettingsScreen` (`components/settings`): profile and edit name, change password, notifications, help, sign out, delete account. This route only loads what deleting the account would remove (the children it can see) and passes its role's wording.
- **settings/change-password.tsx** — The same `ChangePasswordScreen` sheet as teachers have.
- **settings/help.tsx** — The shared `HelpAndSupportScreen` (`components/settings`) with this role's getting-started steps and FAQs, pushed from Settings. Not a hidden tab: since expo-router 58, focusing a tab hidden with `href: null` redirects to the first tab.

## Data flow
1. Parent signs up/logs in → `acceptPendingInvites` runs in AuthContext
2. Invite doc gets `status: 'accepted'` + `parentId` → Cloud Function (`onInviteAccepted`) updates student doc's `parentUserIds` and backfills homework/attendance docs
3. Parent's `studentIds` on user profile lets them fetch student docs by ID
4. `parentUserIds` on homework/attendance docs lets them query via `array-contains`
