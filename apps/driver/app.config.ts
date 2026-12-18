// The native Driver App's build configuration (ADR-0014). What the app asks
// of a phone is said here once, in the words a driver reads when the system
// asks: the position while a route is recorded, the camera for a stop's
// photo and a container's code. It never asks for "all the time" location —
// a route is started with the app open, and the recording is carried on with
// the screen off by Android's foreground service and iOS's location
// background mode, both under the "while using the app" permission — and
// never for the microphone or the photo library.
//
// `DRIVER_APP_ID` names the application id and bundle identifier where a
// build gives one. `DRIVER_ALLOW_CLEARTEXT=true` lets a release build talk
// to a stack on plain http, for a local run; a store build never sets it.
import type { ConfigContext, ExpoConfig } from "expo/config"

/** The theme's primary (src/ui/theme.ts), which the icons are drawn on. */
const PRIMARY = "#0044c0"

const applicationId = process.env.DRIVER_APP_ID?.trim() || "app.waste.driver"
const cleartext = process.env.DRIVER_ALLOW_CLEARTEXT?.trim() === "true"

const WORDS = {
  location: "Waste Driver records the vehicle's position while you drive a route, so the office can follow the route and each stop is marked where it was served.",
  camera: "Waste Driver uses the camera to photograph a stop and to scan a container's code.",
} as const

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Waste Driver",
  slug: "waste-driver",
  version: "1.0.0",
  orientation: "portrait",
  scheme: "waste-driver",
  userInterfaceStyle: "automatic",
  icon: "./assets/icon.png",
  ios: {
    bundleIdentifier: applicationId,
    supportsTablet: true,
    infoPlist: {
      // The app's only encryption is the system's own TLS and keystore.
      ITSAppUsesNonExemptEncryption: false,
      ...(cleartext ? { NSAppTransportSecurity: { NSAllowsArbitraryLoads: true } } : {}),
    },
  },
  android: {
    package: applicationId,
    adaptiveIcon: {
      backgroundColor: PRIMARY,
      foregroundImage: "./assets/adaptive-foreground.png",
      monochromeImage: "./assets/adaptive-monochrome.png",
    },
    // What a library's manifest would add and the app never uses.
    blockedPermissions: ["android.permission.RECORD_AUDIO", "android.permission.ACCESS_BACKGROUND_LOCATION", "android.permission.READ_EXTERNAL_STORAGE", "android.permission.WRITE_EXTERNAL_STORAGE", "android.permission.SYSTEM_ALERT_WINDOW"],
  },
  plugins: [
    "expo-router",
    ["expo-splash-screen", { backgroundColor: PRIMARY, image: "./assets/splash-icon.png", imageWidth: 120 }],
    "expo-status-bar",
    "expo-sqlite",
    // The session is the phone's alone: never in a backup another phone could restore.
    ["expo-secure-store", { faceIDPermission: false, configureAndroidBackup: true }],
    [
      "expo-location",
      {
        locationWhenInUsePermission: WORDS.location,
        locationAlwaysAndWhenInUsePermission: WORDS.location,
        isIosBackgroundLocationEnabled: true,
        isAndroidBackgroundLocationEnabled: false,
        isAndroidForegroundServiceEnabled: true,
        androidForegroundServiceIcon: "./assets/notification-icon.png",
        motionUsagePermission: false,
      },
    ],
    ["expo-camera", { cameraPermission: WORDS.camera, microphonePermission: false, recordAudioAndroid: false }],
    ["expo-image-picker", { cameraPermission: WORDS.camera, photosPermission: false, microphonePermission: false }],
    ["expo-build-properties", { android: { usesCleartextTraffic: cleartext } }],
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
})
