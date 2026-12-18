// The app's root (ADR-0014): the phone's session and controller for every
// screen, and the two screens a driver moves between behind the sign-in —
// expo-router's guard shows the start screen and a route only to a signed-in
// phone, and the sign-in screen only to one that is not, so a sign-out or a
// refused account lands on sign-in from wherever it happened. Until the
// phone's kept session has been read nothing is drawn but the splash, so a
// signed-in driver never sees the sign-in form flash by.
//
// The position task is imported for its effect: the system finds it by name
// when it wakes the app (device/position-task.ts).
import "../device/position-task"

import { useEffect } from "react"
import { DarkTheme, DefaultTheme, SplashScreen, Stack, ThemeProvider } from "expo-router"
import { StatusBar } from "expo-status-bar"
import { SafeAreaProvider } from "react-native-safe-area-context"

import { thisPhone } from "../phone"
import { PhoneProvider, useSessionState } from "../providers/phone-provider"
import { DARK, LIGHT, useTheme } from "../ui/theme"

void SplashScreen.preventAutoHideAsync()

export default function RootLayout() {
  const theme = useTheme()
  const base = theme.dark ? DarkTheme : DefaultTheme
  const colours = theme.dark ? DARK : LIGHT
  return (
    <SafeAreaProvider>
      <ThemeProvider value={{ ...base, colors: { ...base.colors, background: colours.background, card: colours.card, text: colours.foreground, border: colours.border, primary: colours.primary } }}>
        <PhoneProvider phone={thisPhone()}>
          <Screens />
        </PhoneProvider>
        <StatusBar style="auto" />
      </ThemeProvider>
    </SafeAreaProvider>
  )
}

function Screens() {
  const { opened, session } = useSessionState()
  const theme = useTheme()
  useEffect(() => {
    if (opened) void SplashScreen.hideAsync()
  }, [opened])
  if (!opened) return null
  const signedIn = session !== null
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.background } }}>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="index" />
        <Stack.Screen name="routes/[id]" />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" options={{ animation: "none" }} />
      </Stack.Protected>
    </Stack>
  )
}
