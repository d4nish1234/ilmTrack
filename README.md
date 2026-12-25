# IlmTrack

A mobile app for Quran teachers to manage their classes — track students, assign homework (with optional Surah/Ayah tracking), record attendance, and keep parents in the loop. Built for Islamic schools, weekend madrasas, and private Quran tutors.

## Features

**Teachers can:**
- Sign up/sign in with email
- Create and manage classes
- Add students with parent contact info (up to 2 parents)
- Optionally track homework by Surah and Ayah ranges
- Record attendance (present, absent, late, excused)
- Assign homework and track completion + star evaluations
- Generate per-class summary, attendance, and homework reports (in-app + PDF export)
- Invite co-teachers to share access to a class
- Search students quickly from the dashboard

**Parents can:**
- Sign up after receiving an email invite
- View their child's homework assignments
- View their child's attendance records
- Receive push notifications when homework is assigned

## Tech Stack

- **Frontend:** Expo (React Native) with TypeScript
- **Backend:** Firebase JS SDK (Authentication, Firestore, Cloud Functions)
- **UI:** React Native Paper
- **Navigation:** Expo Router
- **Push Notifications:** Expo Notifications + Firebase Cloud Functions

## Prerequisites

- Node.js 18+
- npm or yarn
- Expo Go app on your mobile device (for testing)
- Firebase account

## Getting Started

### 1. Install Dependencies

```bash
npm install
```

### 2. Set Up Firebase

1. Go to [Firebase Console](https://console.firebase.google.com) and create a new project

2. **Enable Authentication:**
   - Go to Authentication > Sign-in method
   - Enable "Email/Password" provider

3. **Create Firestore Database:**
   - Go to Firestore Database > Create database
   - Start in production mode
   - Choose your preferred region

4. **Add a Web App:**
   - Go to Project Settings > Your apps
   - Click "Add app" and select Web (`</>`)
   - Register your app (you can skip Firebase Hosting)
   - Copy the config values for the next step

### 3. Configure Environment Variables

1. Copy the example environment file:
   ```bash
   cp .env.example .env
   ```

2. Open `.env` and fill in your Firebase config values:
   ```
   EXPO_PUBLIC_FIREBASE_API_KEY=your-api-key-here
   EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
   EXPO_PUBLIC_FIREBASE_PROJECT_ID=your-project-id
   EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET=your-project.appspot.com
   EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=123456789
   EXPO_PUBLIC_FIREBASE_APP_ID=1:123456789:web:abc123def456
   ```

   > **Note:** The `.env` file is gitignored for security. Never commit your actual Firebase credentials.

### 4. Deploy Firestore Security Rules

```bash
# Install Firebase CLI if you haven't
npm install -g firebase-tools

# Login to Firebase
firebase login

# Initialize Firebase in the project
firebase init firestore
# Select your project
# Use existing firestore.rules file

# Deploy rules
firebase deploy --only firestore:rules
```

### 5. Run the App

```bash
# Start the development server
npm run start:prod

# Scan the QR code with Expo Go app on your phone
```

Press `i` for iOS simulator or `a` for Android emulator (if you have them set up).

## Project Structure

```
ilmTrack/
├── app/                          # Expo Router screens
│   ├── (auth)/                   # Authentication screens
│   │   ├── login.tsx
│   │   ├── signup.tsx
│   │   └── forgot-password.tsx
│   ├── (teacher)/                # Teacher screens
│   │   ├── index.tsx             # Dashboard with class dropdown
│   │   ├── classes/
│   │   │   ├── create.tsx
│   │   │   └── [classId]/
│   │   │       └── students/
│   │   │           ├── add.tsx
│   │   │           └── [studentId]/
│   │   │               ├── homework/
│   │   │               └── attendance/
│   │   ├── settings.tsx
│   │   └── help.tsx              # Help & Support
│   ├── (parent)/                 # Parent screens
│   │   ├── index.tsx
│   │   ├── homework.tsx
│   │   ├── attendance.tsx
│   │   ├── settings.tsx
│   │   └── help.tsx              # Help & Support
│   └── _layout.tsx               # Root layout
├── src/
│   ├── components/               # Reusable UI components
│   ├── config/                   # Firebase configuration
│   ├── contexts/                 # React contexts (Auth)
│   ├── hooks/                    # Custom hooks
│   ├── services/                 # Firebase CRUD & notifications
│   ├── types/                    # TypeScript types
│   └── utils/                    # Utility functions
├── functions/                    # Firebase Cloud Functions
│   └── src/
│       └── index.ts              # Notification triggers
├── firestore.rules               # Firestore security rules
├── .env                          # Environment variables (gitignored)
└── app.json                      # Expo configuration
```

## Firebase Data Models

### Collections

- **users** - Teacher and parent profiles (role, linked classes/students)
- **classes** - Classes with owner + invited co-teachers
- **students** - Students with parent info and access arrays
- **homework** - Homework assignments (with optional Surah/Ayah and star evaluations)
- **attendance** - Attendance records
- **invites** - Parent invitation tracking
- **adminInvites** - Co-teacher invitation tracking

## Setting Up Push Notifications

Push notifications alert parents when teachers assign new homework.

### 1. Upgrade to Firebase Blaze Plan

Cloud Functions require the Blaze (pay-as-you-go) plan. Don't worry - there's a generous free tier:
- 2 million Cloud Function invocations/month free
- 50,000 Firestore reads/day free
- Expo Push Notifications are completely free

### 2. Install Cloud Functions Dependencies

```bash
cd functions
npm install
cd ..
```

### 3. Deploy Cloud Functions

```bash
firebase deploy --only functions
```

### How It Works

1. When a parent logs in, their Expo push token is saved to Firestore
2. When a teacher creates homework, a Cloud Function triggers
3. The function looks up the student's parents and their push tokens
4. Notifications are sent via Expo's Push API

### Testing Notifications

Push notifications only work on **physical devices**, not simulators. To test:
1. Install the app on a real device via Expo Go
2. Log in as a parent
3. Have a teacher account create homework for that parent's student
4. The parent should receive a push notification

## Setting Up Email (Resend)

The app uses [Resend](https://resend.com) to send two types of emails:
- **Parent invite email** — sent automatically when a teacher adds a new parent to a student
- **Admin notification** — sent when a new teacher account is created

### 1. Set Up Resend

1. Create a [Resend](https://resend.com) account
2. Verify your sending domain under **Domains**
3. Create an API key under **API Keys**

### 2. Configure Environment Variables

Store the Resend API key as a Firebase secret (it is kept in Google Secret Manager, never in a file):

```bash
firebase functions:secrets:set RESEND_API_KEY
```

Then edit `functions/.env` for the non-secret values:

```env
RESEND_FROM_EMAIL=noreply@yourdomain.com   # must use your verified Resend domain
ADMIN_EMAIL=you@youremail.com              # receives new teacher signup alerts
```

> **Note:** Do not put `RESEND_API_KEY` in `functions/.env`. Plain env values are copied into each function's config, where the Firebase CLI writes them into `firebase-debug.log`. That is how an earlier key leaked. To rotate the key, run `secrets:set` again and redeploy.

### 3. Install and Deploy

```bash
cd functions
npm install
cd ..
firebase deploy --only functions
```

### Notes

- Emails silently fail if the API key is missing or Resend returns an error — this prevents email issues from blocking core app functionality.
- Resend's free plan allows 100 emails a day and 3,000 a month. The health check (`/health`) warns at 80 a day and 2,400 a month; see [docs/monitoring.md](docs/monitoring.md).

## Testing with Firebase Emulators

You can run the app against local Firebase emulators, loaded with a made-up demo school, instead of production. Useful for testing, demos and screen recordings.

```bash
npm run emulators        # Terminal 1: Auth, Firestore and Functions, on project demo-ilmtrack
npm run emulators:seed   # Terminal 2: wipe local data and load the demo school
npm run start:local      # the app, connected to the emulators
```

Sign in as any demo account, for example `yusuf.rahman@example.com` (teacher) or `omar.ahmed@example.com` (parent). A second school has easy-to-remember logins: `orgadmin@example.com` (org admin), `teacher@example.com`, `teacher1@example.com` and `parent@example.com`. Every password is `demo1234`, and the seed prints the full list. The emulator UI (Firestore browser, Auth users, function logs) is at `http://127.0.0.1:4200`.

**Your `.env` does not change.** `npm run start:local` sets `EXPO_PUBLIC_USE_EMULATOR` and the project id on the command line. Do not put `EXPO_PUBLIC_USE_EMULATOR=true` in `.env` or `eas.json`: a build that carries it would point every user at `127.0.0.1`.

**No real email.** `functions/.env.local` (gitignored, local only) blanks the Resend key for the emulator. `npm run emulators` refuses to start without it. If it is missing, create it with:

```env
RESEND_API_KEY=
RESEND_FROM_EMAIL=
ADMIN_EMAIL=
```

> **Physical device:** find your machine's LAN IP with `ifconfig | grep "inet "` and run `EXPO_PUBLIC_EMULATOR_HOST=<that IP> npm run start:local`.

> **Back to production:** stop Metro and run `npm run start:prod`. It clears Metro's cache, which drops the emulator settings. `npm run ios` and `npm run android` also use production when they start Metro themselves.

More detail, including what the seed contains and why it is safe, is in "Running locally" in `CLAUDE.md`.

### Running unit tests (emulator required for rules/cleanup tests)

```bash
# Terminal 1
firebase emulators:start --only firestore --project ilmtrack-test

# Terminal 2
npm test
```

Or as a one-shot command:

```bash
firebase emulators:exec --only firestore --project ilmtrack-test "npm test"
```

Pure-function tests (`reportUtils`, `authErrors`, `studentService`) don't need the emulator and can be run anytime:

```bash
npx vitest run tests/reportUtils.test.ts tests/authErrors.test.ts tests/studentService.test.ts
```

## Available Scripts

```bash
# Start the app on local demo data (needs npm run emulators)
npm run start:local

# Start the app on production data
npm run start:prod

# Run on iOS simulator
npm run ios

# Run on Android emulator
npm run android

# Run tests (requires Firestore emulator on port 8280)
npm test

# Deploy Firestore rules
firebase deploy --only firestore:rules

# Run linter
npm run lint
```

## Production Builds (EAS)

For production builds, you'll need EAS (Expo Application Services):

### Cutting a release

```bash
# 1. Bump `version` in app.config.js — see below for why this is not optional
# 2. Build both platforms at once
eas build -p all --profile production

# 3. Submit
eas submit -p ios
eas submit -p android
```

**Always bump `version` in `app.config.js` first.** Two separate things break
if you don't:

- Apple closes a version's "pre-release train" once it ships, so re-submitting
  under a live version fails with `Invalid Pre-Release Train`.
- `VersionGate` compares this exact string, so two builds sharing a version are
  indistinguishable to `minSupportedVersion`. Raising the minimum to a version
  that two different builds claim would let the older one through.

`ios.buildNumber` and `android.versionCode` are deliberately absent:
`eas.json` sets `appVersionSource: "remote"` with `autoIncrement`, so EAS
assigns those. `version` is the only one to touch by hand.

Keep both platforms on the same version. Shipping iOS 1.6 while Android is
still 1.5 means the minimum cannot be raised without locking out every Android
user — `npm run min-version` in ilmtrack-admin checks Apple only, because
Google publishes no equivalent endpoint.

The help screens read this value through `Constants.expoConfig.version`, so
they follow the bump on their own.

### Initial Setup

```bash
# Install EAS CLI globally
npm install -g eas-cli

# Login to your Expo account
eas login

# Configure your project (creates eas.json)
eas build:configure
```

### Set Up EAS Environment Variables

Before building, set your Firebase environment variables in EAS:

```bash
# Create environment variables for all build profiles
eas env:create --name EXPO_PUBLIC_FIREBASE_API_KEY --value "your-api-key" --environment production --environment preview --environment development
eas env:create --name EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN --value "your-auth-domain" --environment production --environment preview --environment development
eas env:create --name EXPO_PUBLIC_FIREBASE_PROJECT_ID --value "your-project-id" --environment production --environment preview --environment development
eas env:create --name EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET --value "your-storage-bucket" --environment production --environment preview --environment development
eas env:create --name EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID --value "your-sender-id" --environment production --environment preview --environment development
eas env:create --name EXPO_PUBLIC_FIREBASE_APP_ID --value "your-app-id" --environment production --environment preview --environment development

# Verify your environment variables
eas env:list production
```

### Building for iOS

```bash
# Development build (for testing on device)
eas build --profile development --platform ios

# Production build (for App Store)
eas build --profile production --platform ios

# Submit to App Store
eas submit --platform ios
```

**Requirements for iOS:**
- Apple Developer account ($99/year)
- App Store Connect access
- EAS will guide you through Apple authentication

### Building for Android

```bash
# Development build (for testing on device)
eas build --profile development --platform android

# Preview build (sideloadable .apk for internal testing)
eas build -p android --profile preview

# Production build (for Play Store)
eas build --profile production --platform android

# Submit to Play Store
eas submit --platform android
```

**Requirements for Android:**
- Google Play Console account ($25 one-time)
- For Play Store submission: create a service account key

### Build Both Platforms

```bash
# Build for both iOS and Android
eas build --profile production --platform all
```

### Common EAS Prompts

During your first build, EAS may ask:

| Prompt | Answer |
|--------|--------|
| "Install expo-dev-client?" | **No** for production builds, **Yes** for development builds |
| "Generate a new Android Keystore?" | **Yes** (EAS manages it for you) |
| "Log in to Apple Developer?" | Follow the prompts to authenticate |

## Troubleshooting

### "Firebase: Error (auth/api-key-not-valid)"
Make sure your `.env` file has the correct Firebase config values. After updating `.env`, restart Metro with cache cleared:
```bash
npm run start:prod
```

### "Missing Firestore index"
When you see index errors in the console, click the link provided to create the required composite index in Firebase Console.

### Environment variables not loading
- Ensure your `.env` file is in the project root
- Variable names must start with `EXPO_PUBLIC_` to be accessible in the app
- Restart Metro with `--clear` flag after changing `.env`

## Generating TEST_CASES.md as PDF

```bash
npx md-to-pdf TEST_CASES.md
```

This produces `TEST_CASES.pdf` in the project root.

## Support

For questions or issues, contact: info@youngmomins.com

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Submit a pull request

## License

MIT
