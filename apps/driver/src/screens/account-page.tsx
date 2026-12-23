// The driver's account (ADR-0014): whose login this is, a new password (#712,
// #150) and the sign-out, which forgets the driver's day on this phone first.
// Auth verifies the current password before the new one is set and judges the
// new one in its own words; that the two new ones are the same is this form's
// alone to ask, so a typo never reaches Auth.
import { useState } from "react"
import { Check, Key, SignOut } from "phosphor-react-native"

import { PasswordChangeRefused } from "@waste/client/auth"

import { useDriverAppState, useSession, useSessionState } from "../providers/phone-provider"
import { TextField } from "../ui/form"
import { ActionBar, Button, MenuRow, Note, Notice, Page, Question, Rows } from "../ui/kit"

export function AccountPage({ onClose }: { onClose: () => void }) {
  const { me } = useDriverAppState()
  const email = useSessionState().session?.email ?? null
  const [over, setOver] = useState<"password" | "sign-out" | null>(null)
  const [changed, setChanged] = useState(false)
  // A login that drives nothing has an address and no driver's name.
  const name = me?.driver.name ?? null
  return (
    <Page title={name ?? email ?? "Your account"} {...(name === null || email === null ? {} : { sub: email })} onClose={onClose}>
      {changed ? <Note icon={Check}>Your password is changed. Use the new one the next time you sign in.</Note> : null}
      <Rows>
        <MenuRow first icon={Key} label="Change password" onPress={() => setOver("password")} />
        <MenuRow icon={SignOut} label="Sign out" onPress={() => setOver("sign-out")} />
      </Rows>
      {over === "password" ? (
        <ChangePasswordPage
          onClose={() => setOver(null)}
          onChanged={() => {
            setChanged(true)
            setOver(null)
          }}
        />
      ) : null}
      {over === "sign-out" ? <SignOutQuestion onClose={() => setOver(null)} /> : null}
    </Page>
  )
}

function SignOutQuestion({ onClose }: { onClose: () => void }) {
  const session = useSession()
  const [leaving, setLeaving] = useState(false)
  return (
    <Question
      title="Sign out?"
      sub="You need your e-mail and password to sign in again."
      onClose={onClose}
      foot={
        <ActionBar>
          <Button label="Cancel" size="bar" onPress={onClose} />
          <Button
            label="Sign out"
            variant="main"
            size="bar"
            grow
            busy={leaving}
            onPress={() => {
              setLeaving(true)
              void session.signOutOfPhone().finally(() => setLeaving(false))
            }}
          />
        </ActionBar>
      }
    />
  )
}

const NEW = { secret: true, autoCapitalize: "none", autoComplete: "new-password", textContentType: "newPassword" } as const

function ChangePasswordPage({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const session = useSession()
  const [current, setCurrent] = useState("")
  const [next, setNext] = useState("")
  const [again, setAgain] = useState("")
  const [differs, setDiffers] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (busy) return
    setRefused(null)
    setDiffers(next !== again)
    if (next !== again) return
    setBusy(true)
    try {
      await session.updatePassword(current, next)
      onChanged()
    } catch (caught) {
      setRefused(caught instanceof PasswordChangeRefused ? caught.message : "The password could not be changed")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Page
      title="Change password"
      // While a change is in flight the page stays open, so its answer lands in the form that asked.
      onClose={() => {
        if (!busy) onClose()
      }}
      foot={
        <ActionBar>
          <Button label="Change password" variant="main" size="bar" grow busy={busy} disabled={current === "" || next === "" || again === ""} onPress={() => void submit()} />
        </ActionBar>
      }
    >
      <TextField label="Current password" value={current} onChangeText={setCurrent} secret autoCapitalize="none" autoComplete="current-password" textContentType="password" />
      <TextField label="New password" value={next} onChangeText={setNext} {...NEW} />
      <TextField label="Confirm new password" value={again} onChangeText={setAgain} error={differs ? "The two new passwords are not the same." : null} {...NEW} />
      {refused === null ? null : <Notice title={refused} />}
    </Page>
  )
}
