import { initializeApp, getApps, getApp } from 'firebase/app';
import { initializeAuth, getReactNativePersistence, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
};

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

const auth = initializeAuth(app, {
  persistence: getReactNativePersistence(AsyncStorage),
});

const firestore = getFirestore(app);
const functions = getFunctions(app);

// `npm run start:local` sets EXPO_PUBLIC_USE_EMULATOR=true to connect to the local
// Firebase emulators (`npm run emulators`). Never set it in .env or eas.json.
if (process.env.EXPO_PUBLIC_USE_EMULATOR === 'true') {
  // The Android emulator reaches the Mac as 10.0.2.2. A physical device needs
  // EXPO_PUBLIC_EMULATOR_HOST set to the Mac's LAN IP.
  const host =
    process.env.EXPO_PUBLIC_EMULATOR_HOST || (Platform.OS === 'android' ? '10.0.2.2' : '127.0.0.1');
  connectAuthEmulator(auth, `http://${host}:9299`, { disableWarnings: true });
  connectFirestoreEmulator(firestore, host, 8280);
  connectFunctionsEmulator(functions, host, 5201);
}

export { app, auth, firestore, functions };
