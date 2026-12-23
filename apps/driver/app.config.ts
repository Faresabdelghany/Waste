// The native Driver App's build configuration (ADR-0014). What the app asks
// of a phone is said here once, in the words a driver reads when the system
// asks: the position while a route is recorded, the camera for a stop's
// photo. It never asks for "all the time" location —
// a route is started with the app open, and the recording is carried on with
// the screen off by Android's foreground service and iOS's location
// background mode, both under the "while using the app" permission — and
// never for the microphone or the photo library.
//
// `DRIVER_APP_ID` names the application id and bundle identifier where a
// build gives one. `DRIVER_ALLOW_CLEARTEXT=true` lets a release build talk
// to a stack on plain http, for a local run; a store build never sets it.
import type { ConfigContext, ExpoConfig } from "expo/config"

/** The theme's accent (src/ui/theme.ts), which the icons are drawn on. */
const ACCENT = "#ff7a2f"

/** The app's typeface, built in: nothing is loaded when it starts. The weights are the theme's. The design's semibold is 650, which the package has no file of and React Native no name for: assets/fonts holds that weight of the same variable font, and stands in as 600. */
const FIGTREE = [
  { weight: 500, path: "./node_modules/@expo-google-fonts/figtree/500Medium/Figtree_500Medium.ttf" },
  { weight: 600, path: "./assets/fonts/Figtree-650.ttf" },
  { weight: 700, path: "./node_modules/@expo-google-fonts/figtree/700Bold/Figtree_700Bold.ttf" },
]

const applicationId = process.env.DRIVER_APP_ID?.trim() || "app.waste.driver"
const cleartext = process.env.DRIVER_ALLOW_CLEARTEXT?.trim() === "true"

const WORDS = {
  location: "Waste Driver records the vehicle's position while you drive a route, so the office can follow the route and each stop is marked where it was served.",
  camera: "Waste Driver uses the camera to photograph a stop.",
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
      backgroundColor: ACCENT,
      foregroundImage: "./assets/adaptive-foreground.png",
      monochromeImage: "./assets/adaptive-monochrome.png",
    },
    // What a library's manifest would add and the app never uses.
    blockedPermissions: ["android.permission.RECORD_AUDIO", "android.permission.ACCESS_BACKGROUND_LOCATION", "android.permission.READ_EXTERNAL_STORAGE", "android.permission.WRITE_EXTERNAL_STORAGE", "android.permission.SYSTEM_ALERT_WINDOW"],
  },
  plugins: [
    "expo-router",
    ["expo-splash-screen", { backgroundColor: ACCENT, image: "./assets/splash-icon.png", imageWidth: 120 }],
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
    ["expo-font", { android: { fonts: [{ fontFamily: "Figtree", fontDefinitions: FIGTREE }] }, ios: { fonts: FIGTREE.map((font) => font.path) } }],
    "@maplibre/maplibre-react-native",
    ["expo-build-properties", { android: { usesCleartextTraffic: cleartext } }],
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
})
