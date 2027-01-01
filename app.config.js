// The brand colour (dark indigo), shared with the app's theme (src/constants/theme.ts).
const brand = require('./src/constants/brand.json');

module.exports = {
  expo: {
    name: 'ilmTrack',
    slug: 'ilmtrack',
    version: '1.21.0',
    orientation: 'portrait',
    scheme: 'ilmtrack',
    userInterfaceStyle: 'light',
    icon: './assets/icon.png',
    splash: {
      backgroundColor: brand.primary,
    },
    ios: {
      icon: './assets/icon.png',
      supportsTablet: true,
      bundleIdentifier: 'com.danishmahboob.ilmtrack',
      infoPlist: {
        ITSAppUsesNonExemptEncryption: false,
      },
    },
    android: {
      adaptiveIcon: {
        foregroundImage: './assets/adaptive-icon.png',
        backgroundColor: brand.primary,
      },
      package: 'com.danishmahboob.ilmtrack',
      googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? './google-services.json',
    },
    web: {
      bundler: 'metro',
      output: 'static',
    },
    plugins: [
      'expo-router',
      [
        'expo-splash-screen',
        {
          image: './assets/splash-icon.png',
          backgroundColor: brand.primary,
          imageWidth: 200,
        },
      ],
      'expo-asset',
      [
        'expo-notifications',
        {
          sounds: [],
        },
      ],
      [
        // Foreground ("while using") only: location is checked when a teacher
        // starts a shift and when an admin pins a location. No background
        // location, so no ACCESS_BACKGROUND_LOCATION and no store declaration
        // for it. The plugin writes all three iOS strings regardless; they are
        // set to the same honest text so none says more than we do.
        'expo-location',
        {
          locationWhenInUsePermission:
            'ilmTrack checks that you are at your school when you start a shift.',
          locationAlwaysPermission:
            'ilmTrack checks that you are at your school when you start a shift.',
          locationAlwaysAndWhenInUsePermission:
            'ilmTrack checks that you are at your school when you start a shift.',
          isIosBackgroundLocationEnabled: false,
          isAndroidBackgroundLocationEnabled: false,
        },
      ],
      '@react-native-community/datetimepicker',
      // Android's calendar, time picker and alerts in the brand colour. Lighter on
      // a phone in dark mode, where those pop-ups are dark.
      ['./plugins/withAndroidAccent', { light: brand.primary, dark: '#b4b6ff' }],
      'expo-font',
      'expo-sharing',
      'expo-status-bar',
      // Opens Quran Mode homework on quran.com in an in-app browser sheet.
      'expo-web-browser',
      // Plays the demo video from the login screen's How ilmTrack works.
      'expo-video',
    ],
    experiments: {
      typedRoutes: true,
    },
    extra: {
      router: {
        origin: false,
      },
      eas: {
        projectId: 'fb8be349-09a5-41e1-87ea-168a77ad6191',
      },
    },
    owner: 'd4nish1234',
  },
};
