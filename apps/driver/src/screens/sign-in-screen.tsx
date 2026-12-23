// Sign in (ADR-0014): e-mail and password to Auth, and above the form why the
// last session ended where it was not the driver's own sign-out. A build that
// names no API says so and offers no form, and never a fixture or demo stop.
import { useState } from "react"
import { StyleSheet, View } from "react-native"

import { useSession, useSessionState } from "../providers/phone-provider"
import { endingSentence, NOT_CONFIGURED, refusedSignIn } from "../session"
import { TextField } from "../ui/form"
import { ActionBar, Button, Ground, Mark, Notice, Txt } from "../ui/kit"
import { space } from "../ui/theme"

/** An address in the shape a browser's `type="email"` field lets through: something, an @, something, no spaces. Auth judges the rest. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+$/

export function SignInScreen() {
  const session = useSession()
  const { ended } = useSessionState()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const why = endingSentence(ended)
  // The API's account refusal only: Auth refuses a refresh for many reasons and says why itself.
  const accountRefused = ended?.reason === "refused" && ended.by === "api"
  const ready = EMAIL_SHAPE.test(email.trim()) && password !== ""

  const submit = async () => {
    // The keyboard's own "go" comes here too, past the button.
    if (busy || !ready) return
    setBusy(true)
    setError(null)
    try {
      await session.signIn(email, password)
    } catch (caught) {
      setError(refusedSignIn(caught))
    } finally {
      setBusy(false)
    }
  }

  const title = (
    <View style={styles.title}>
      <Mark size={76} />
      <Txt variant="address" header>
        Sign in to drive
      </Txt>
    </View>
  )
  if (!session.configured)
    return (
      <Ground>
        {title}
        <Txt tone="soft">{NOT_CONFIGURED}</Txt>
      </Ground>
    )
  return (
    <Ground
      foot={
        <ActionBar>
          <Button label="Sign in" variant="main" size="bar" grow busy={busy} disabled={!ready} onPress={() => void submit()} />
        </ActionBar>
      }
    >
      {title}
      {why === null ? null : <Notice title={why} />}
      {/* The API's sentence is accurate and no help on its own: a deactivated account is the office's to restore (#261). */}
      {accountRefused ? <Txt tone="soft">If you signed in here before, your account may have been deactivated. Ask your office to restore it.</Txt> : null}
      <TextField testID="sign-in-email" label="E-mail" value={email} onChangeText={setEmail} keyboardType="email-address" inputMode="email" autoCapitalize="none" autoComplete="email" textContentType="username" returnKeyType="next" />
      <TextField testID="sign-in-password" label="Password" value={password} onChangeText={setPassword} secret error={error} autoCapitalize="none" autoComplete="current-password" textContentType="password" returnKeyType="go" onSubmitEditing={() => void submit()} />
    </Ground>
  )
}

const styles = StyleSheet.create({ title: { gap: space.xl, paddingTop: 24, paddingBottom: space.md } })
