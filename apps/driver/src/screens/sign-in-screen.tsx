// Sign in (ADR-0014): the phone's own, where the web sends a driver to the
// office's `/login`. E-mail and password to Auth, in Auth's words where it
// refuses; above the form, why the last session ended where it was not the
// driver's own sign-out. A build that names no API says so and offers no
// form, and never a fixture or demo stop.
import { useState } from "react"
import { Truck } from "phosphor-react-native"

import { SignInRefused } from "@waste/client/auth"

import { useSession, useSessionState } from "../providers/phone-provider"
import { endingSentence, NOT_CONFIGURED } from "../session"
import { Button, Card, Field, Notice, Row, Screen, Stack, Txt } from "../ui/kit"
import { useTheme } from "../ui/theme"

/** An address in the shape the web's `type="email"` field lets through: something, an @, something, no spaces. Auth judges the rest. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+$/

export function SignInScreen() {
  const theme = useTheme()
  const session = useSession()
  const { ended } = useSessionState()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const why = endingSentence(ended)
  // The API's account refusal only: Auth refuses a refresh for many reasons and says why itself.
  const accountRefused = ended?.reason === "refused" && ended.by === "api"
  const ready = EMAIL_SHAPE.test(email.trim()) && password !== ""

  const submit = async () => {
    // The keyboard's own "go" comes here too, past the button.
    if (busy || !ready) return
    setBusy(true)
    setError("")
    try {
      await session.signIn(email, password)
    } catch (caught) {
      setError(caught instanceof SignInRefused ? caught.message : "Sign-in failed")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen>
      <Row gap={8}>
        <Truck size={28} color={theme.accentText} weight="duotone" />
        <Txt variant="heading">Driver App</Txt>
      </Row>
      <Card>
        <Txt variant="title">Sign in to drive</Txt>
        {!session.configured ? (
          <Txt muted>{NOT_CONFIGURED}</Txt>
        ) : (
          <Stack>
            {why === null ? null : (
              <Notice tone="destructive" role="alert">
                {why}
              </Notice>
            )}
            {/* The API's sentence is accurate and no help on its own: a deactivated account is the office's to restore (#261). */}
            {accountRefused ? <Txt variant="small" muted>If you signed in here before, your account may have been deactivated. Ask your office to restore it.</Txt> : null}
            <Field testID="sign-in-email" label="E-mail" value={email} onChangeText={setEmail} keyboardType="email-address" inputMode="email" autoCapitalize="none" autoComplete="email" textContentType="username" returnKeyType="next" />
            <Field testID="sign-in-password" label="Password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="current-password" textContentType="password" returnKeyType="go" onSubmitEditing={() => void submit()} />
            {error === "" ? null : (
              <Notice tone="destructive" role="alert">
                {error}
              </Notice>
            )}
            <Button label={busy ? "Signing in…" : "Sign in"} size="large" busy={busy} disabled={!ready} onPress={() => void submit()} />
          </Stack>
        )}
      </Card>
    </Screen>
  )
}
