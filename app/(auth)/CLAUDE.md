# app/(auth)/

Authentication screens. Shared layout with no bottom tabs.

## Screens
- **login.tsx** — Email/password sign in. Redirects to teacher or parent dashboard based on role. A **How ilmTrack works** link under Sign Up opens how-it-works.tsx.
- **how-it-works.tsx** — For people who haven't signed in: the shared `HelpSheet` as a native bottom sheet, with a Teacher | Parent toggle (three steps each, so the height doesn't jump), then Watch a 2-minute demo (demo.tsx) and a mailto for schools with several teachers (organizations are set up for people in ilmtrack-admin, not self-serve). Never opens by itself. Keep the steps true to the app: only a class owner adds co-teachers; parents get push for new homework only.
- **demo.tsx** — The demo video (`assets/ilmtrack-demo.mp4`, bundled, ~4 MB, portrait) full screen with `expo-video`, autoplaying, X to close back to the sheet.
- **signup.tsx** — Email/password + role selection (teacher or parent), with a one-line hint under it for the chosen role, + first/last name. Sends verification email. If parent, immediately runs `acceptPendingInvites`.
- **verify-email.tsx** — Shown when `emailVerified === false`. Has resend button + reload button. Polls Firebase Auth for verification status.
- **forgot-password.tsx** — Sends password reset email via Firebase Auth.

## Routing
`_layout.tsx` defines a Stack navigator. Auth state is checked in `app/index.tsx` — if authenticated and verified, redirects to `(teacher)` or `(parent)` based on role.
