// Change password (#712, #150), from the Driver App's header: the web's
// dialog (apps/web/components/auth/change-password-dialog.tsx) as a sheet.
// Auth verifies the current password before the new one is set and judges
// the new one in its own words; the confirmation is this form's alone, so a
// typo never reaches Auth.
import { useState } from "react"

import { PasswordChangeRefused } from "@waste/client/auth"

import { useSession } from "../providers/phone-provider"
import { Button, Field, Notice, Sheet } from "../ui/kit"

export function ChangePasswordSheet({ open, onClose, onChanged }: { open: boolean; onClose: () => void; /** Told once the password has changed, after the sheet closed. */ onChanged: () => void }) {
  const session = useSession()
  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmation, setConfirmation] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  const close = () => {
    // While a change is in flight the sheet stays open, so its answer lands in the form that asked.
    if (busy) return
    setCurrentPassword("")
    setNewPassword("")
    setConfirmation("")
    setError("")
    onClose()
  }

  const submit = async () => {
    if (busy) return
    if (newPassword !== confirmation) {
      setError("The new password and its confirmation are not the same")
      return
    }
    setBusy(true)
    setError("")
    try {
      await session.updatePassword(currentPassword, newPassword)
      setCurrentPassword("")
      setNewPassword("")
      setConfirmation("")
      onClose()
      onChanged()
    } catch (caught) {
      setError(caught instanceof PasswordChangeRefused ? caught.message : "The password could not be changed")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={open}
      onClose={close}
      title="Change password"
      footer={
        <>
          <Button label="Cancel" variant="outline" onPress={close} disabled={busy} />
          <Button label={busy ? "Changing…" : "Change password"} onPress={() => void submit()} busy={busy} disabled={currentPassword === "" || newPassword === "" || confirmation === ""} />
        </>
      }
    >
      <Field label="Current password" value={currentPassword} onChangeText={setCurrentPassword} secureTextEntry autoCapitalize="none" autoComplete="current-password" textContentType="password" />
      <Field label="New password" value={newPassword} onChangeText={setNewPassword} secureTextEntry autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" />
      <Field label="Confirm new password" value={confirmation} onChangeText={setConfirmation} secureTextEntry autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" />
      {error === "" ? null : (
        <Notice tone="destructive" role="alert">
          {error}
        </Notice>
      )}
    </Sheet>
  )
}
