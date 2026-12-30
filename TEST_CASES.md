# IlmTrack — Manual Test Cases

---

## 1. Authentication and Class creation

### 1.1 Sign Up — Teacher
- Sign up with a new email, select **Teacher** role
- Don't verify yet. Attempt login without verifying email — blocked with message
- Verify email sent
- Resend verify email
- Complete verification
- Verify admin received an email about teacher signup after verification
- Confirm redirected to teacher home after login

### 1.2 Create Class
- Attempt to create with empty name — validation error shown
- Create a new class — appears in class list and is the selected class when the sheet closes

### 1.3 Edit Class
- Rename a class — change saved and reflected in list
- Add a student and random parent email
- Delete a class — removed from list; all students in it should also be removed

### 1.4 Sign Up — Parent
- As admin send out an invite to a parent with a child
- Sign up the parent with an email that has a pending invite
- Confirm linked student(s) appear automatically on home screen
- Sign up with a fresh email (no invite) — confirm empty state shown

### 1.3 Login - Admin and Parent
- Login with valid credentials — correct dashboard shown for role
- Login with wrong password — error shown
- Use "Forgot Password" — reset email received, can set new password
- Settings > Change Password: a wrong old password is refused on its field; the right one changes it, and only the new one signs in

---

## 2. Teacher — Classes

### 2.1 Invite Another Teacher to Class
- Add another teacher's email to the class admin list
- That teacher receives an invite email
- Teacher accepts the invite and can see the class and its students
- An email that already has a verified teacher account: "Teacher added", their row shows their name and Signed up at once
- An email with no account: their row shows the email and Invited until they sign up and verify
- Tap that teacher, Remove from Class — they lose access to the class data

### 2.2 A School's Classes (org admin)
- Organization > Classes lists every class at the school with its teacher; tapping one lists its students
- Tap a student — details, homework and attendance show, with nothing to add, evaluate or edit; a student in two of the school's classes switches between them under Classes
- ⋮ > Edit Student: change the name, add, change and remove a parent, remove them from the class
- ⋮ > Edit Class: rename it, add and remove a teacher
- Class Owner: each teacher shows their email under the name; filter by either, tap a teacher, confirm — back on Edit Class with the new owner; the old one is under Teacher Access and still sees everything
- Remove the old owner under Teacher Access — they no longer see the class
- Parents still see all their child's homework and attendance
- Delete Class at the end — back on the class list, the class and its records gone
- As a teacher who isn't an admin, open Edit Class on a school's class — no Delete, a note says only the admin can. On a class outside the school, Delete is there

---

## 3. Teacher — Students

### 3.1 Add Student
- Add a student with first name, last name, and at least one parent email
- Student appears in class list with correct name
- Invite email sent to parent
- Another teacher at the same school enters that parent's email — the child is offered; adding them puts the same child in both classes, and the parent still sees one
- The same, but choose "Add a new child" and misspell the name — asked "Is this the same child?"; Yes enrols, No adds a second child
- A teacher outside the school enters that parent's email — nothing is found
- Look up a parent who signed up and changed their name in Settings, then "Add a new child" — their new name shows and can't be typed over; go back and enter another email — the name is empty
- Turn Quran Mode on for that student in one class — the other class's stays as it was

### 3.2 Edit Student
- Edit a student's name — change reflected in list and detail view
- Add a second parent — invite sent to new parent, their row shows Invited; Add Parent is gone
- Tap a parent who signed up — the name can't be changed; a new email asks first
- Add Parent (here, and the second parent in Add Student) — asks for the email, then Continue: signed up here shows their own name, locked; invited here fills in the typed name, editable; anyone else gives empty name fields
- Change the email after that — the name goes away until Continue is pressed again
- Remove a parent — asks first; the only parent can't be removed

### 3.3 Remove Student from Class
- Edit Student → Remove from Class — removed from class list
- Confirm homework and attendance records for that student are also cleaned up
- Remove student as owner teacher and co-teacher — linked parent no longer sees that student's homework or attendance.
- Remove a student who is also in another class — they stay in the other class with its homework and attendance, and their parent still sees them.
- Delete a class with a student who is also in another class — the student stays in the other one.

### 3.4 Search Students
- Search by first/last name — correct students returned
- Search with no match — empty state shown

### 3.5 Test homework
- Create a homework and attendance with main teacher and ensure co-teacher can evaluate that homework and view attendance
- Create a homework and attendance with co teacher and ensure the main teacher can evaluate that homework and view attendance
- Edit homework (title, due date, notes, status). Changes reflected immediately in teacher and parent views
---

## 4. Teacher — Homework

### 4.1 Assign Homework
- Assign homework to a student with a title, notes and description
- Appears in student's homework list
- Parent receives push notification (if token registered)

### 4.2 Evaluate Homework
- Open homework item and set an evaluation (e.g. Excellent, Good, Needs Work)
- Evaluation label shown on homework card

### 4.3 Quran Mode (Surah/Ayah Title)
- Open Add Homework for a student — tap `...` menu in header — "Quran Mode" option visible
- Enable Quran Mode — title field replaced with From (Surah / Ayah) and To (Surah / Ayah) fields
- Tap a Surah field — picker modal opens with full list of 114 surahs and a search bar
- Search by surah name, Arabic name, or number — list filters correctly
- Select a surah — picker closes, surah name shown in the field
- Tap Ayah field (disabled until surah selected) — grid of ayah numbers shown for that surah
- Select a "From" surah and ayah — "To" auto-fills to the next ayah (wraps to next surah at end)
- Adjust "To" surah/ayah manually — change saved
- Submit homework — title stored as readable string (e.g. "Al-Fatihah 1:1 - Al-Fatihah 1:7")
- Parent sees the homework title as a normal concatenated string
- Disable Quran Mode via `...` menu — title field reverts to free text, composed title remains editable
- Quran Mode setting persists per student — re-opening Add Homework for the same student retains the toggle
- Quick-add homework modal ("+" button on home screen) — same `...` menu and Quran Mode behavior
- Edit Homework page — always shows free text title regardless of Quran Mode (no parsing back)
- Older app versions without Quran Mode — homework title displays as plain text, no errors

### 4.4 Homework List
- Homework sorted by date (most recent first)
- Load more pagination works — older records load on scroll/tap

### 4.4 Home Screen — Quick Actions
- Today's homework count shown for each class
- Mark attendance directly from home screen

---

## 5. Teacher — Attendance

### 5.1 Mark Attendance
- Mark a student present/absent/late for a given date
- Attempt to mark the same date twice — prompted to update existing record

### 5.2 Attendance List
- One month at a time, newest first; the arrows step, the dates go back to this month, the calendar icon jumps to any month
- Change a status or delete from a row's menu; org admins have no menu

### 5.3 Reports
- Open class reports — attendance calendar renders correctly
- Navigate between months — data updates
- Homework completion stats shown per student
- Export / share report works

---

## 6. Teacher — Parents

### 6.1 Invite Parent
- Add parent email to a student — invite email sent
- The parent shows Invited until they sign up, then Signed up

### 6.2 Update Parent Email
- re-link one parent to another and existing homework and attendance visible to new parent. Parent should sees all historical records after being linked.

### 6.2 Remove Parent
- Remove a parent from a student — they lose access to that student's data
- Parent no longer sees the student after next refresh

---

## 7. Invited Teacher (Shared Class Access)

### 7.1 Accepting Invite
- Teacher receives invite email, signs up/logs in
- Shared class appears in their class list

### 7.2 Permissions
- Invited teacher can view all students in the shared class
- Invited teacher can add/edit/delete homework for those students
- Invited teacher can mark attendance
- Invited teacher CANNOT see classes they weren't invited to

### 7.3 Access Revoked
- Class owner removes invited teacher — they can no longer see the class or its data after next refresh

---

## 8. Parent — Home

### 8.1 Dashboard
- Linked children shown on home screen
- Recent homework summary shown
- Recent attendance summary shown

### 8.2 Child Filter
- If multiple children, filter by child — data updates to show only that child's records

### 8.3 Pull to Refresh
- Pull to refresh checks for new invites — newly linked children appear
- click on refresh button (top right) of home, homework, and attendance pages to refresh data

---

## 9. Parent — Homework

### 9.1 View Homework
- All homework for linked children listed
- Homework shows student name, title, due date, evaluation if set
- Filter by child (child filter) works

### 9.2 Pagination
- Load more shows older homework records

---

## 10. Parent — Attendance

### 10.1 View Attendance
- One month of attendance for linked children listed; arrows, dates and calendar icon as for teachers
- Each record shows student name, date, status (present/absent/late)
- Filter by child works

### 10.2 Older months
- An earlier month shows its records, with the same child still chosen

---

## 11. Security / Permissions

### 11.1 Cross-Teacher Isolation
- Teacher A cannot see Teacher B's students, homework, or attendance

### 11.2 Parent Isolation
- Parent can only see students they are linked to
- Unlinked parent gets no results (not an error, just empty)

### 11.3 Invited Teacher Isolation
- Invited teacher can only see classes they were explicitly invited to

### 11.4 Parent Cannot Write
- Parent has no way to create or edit homework or attendance records

### 11.5 Unauthenticated Access
- Logging out and attempting to access any deep link shows login screen

---

## 12. Settings & Account

### 12.1 Push Notifications
- Enable notifications — token registered to user profile
- Disable notifications — token removed

### 12.2 Sign Out
- Sign out redirects to login screen
- Re-login restores correct state

### 12.3 Account Info
- Name and email displayed correctly in settings
- App version at the very bottom of Settings (teacher and parent), not on Help & Support; Email Support starts a message with the version and phone type in it

### 12.4 Delete Account — Parent
- Open Help & Support from parent settings — Danger Zone section visible at the bottom with red title and bordered container
- Tap "Delete Account" in Danger Zone — confirmation modal appears
- Modal lists all linked students by name (e.g. "You will lose access to: • Ahmad • Sara")
- Modal shows re-linking message: "If you re-create your account with the same email, you will be re-linked to your students automatically."
- Tap "Cancel" — modal dismisses, account unchanged
- Enter wrong password and tap "Yes, Delete My Account" — error shown ("Incorrect Password")
- Enter correct password and tap "Yes, Delete My Account" — loading state shown while deletion is in progress
- After deletion: redirected to login/signup screen
- Attempt to sign in with the deleted account credentials — login fails (account no longer exists)
- Sign up with the same email after deletion — new account created, automatically re-linked to students
- Verify the deleted user's Firestore `users` doc no longer exists
- Parent FAQ entry "How do I delete my account?" references the Danger Zone section on the Help & Support page

### 12.5 Delete Account — Teacher
- Open teacher Help & Support — Danger Zone section visible at the bottom with red title and bordered container
- FAQ entry "How do I delete my account?" references the Danger Zone section
- Tap "Delete Account" — confirmation modal appears
- Modal lists owned classes with student counts (e.g. "• Quran Class (5 students)")
- Modal lists co-teacher classes (e.g. "You will be removed as co-teacher from: • Tajweed Class")
- Modal shows warning: "This action cannot be undone."
- Tap "Cancel" — modal dismisses, account unchanged
- Enter wrong password and tap "Yes, Delete My Account" — error shown ("Incorrect Password")
- Enter correct password and confirm — loading state shown

### 12.6 Delete Account — Teacher (Class Owner Only)
- Teacher owns a school's class: the confirmation says it goes to the school's admin; afterwards the admin owns it with every student and record
- A school's only admin: must pick the next admin before the red button works; that person then sees the Organization tab and gets their classes
- Teacher owns 2 classes (neither a school's) with students and is NOT a co-teacher
- Delete account — both classes and all their students, homework, attendance records are deleted
- Parent links for all students in those classes are cleaned up (studentIds removed from parent user docs)
- Teacher's `users` doc and Firebase Auth account no longer exist

### 12.7 Delete Account — Teacher (Co-Teacher Only)
- Teacher owns no classes but is co-teacher on 1 class
- Delete account — teacher is removed from that class's admins array
- Teacher's userId removed from `invitedTeacherIds` on student/homework/attendance docs (via Cloud Function)
- Original class owner's class and data are unaffected

### 12.8 Delete Account — Teacher (Owner + Co-Teacher)
- Teacher owns 2 classes and is co-teacher on 1 other class
- Confirmation modal shows all 3 classes: 2 owned (will be deleted) and 1 shared (will be removed from)
- Delete account — owned classes fully deleted, removed as co-teacher from the other class
- All cleanup verified as in 12.6 and 12.7 combined

---

## 13. Edge Cases

| Scenario | Expected |
|---|---|
| Student with no homework yet | Empty state, no crash |
| Student with no attendance yet | Empty state, no crash |
| Parent with no linked children | Empty state shown, prompt to contact teacher |
| Invited teacher accepts invite when already signed in | Class appears after next app refresh |
| Two parents invite same parent email to same student | Deduplication — parent linked once |
| Teacher deletes class that has students | Students and their records removed cleanly |
| Homework assigned for a past date | Saved correctly, shown in list |
| Network offline | Graceful error, no crash |
