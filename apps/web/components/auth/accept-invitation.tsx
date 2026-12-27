"use client"

// An invitation's page (ADR-0017), public: a new Company's administrator
// opens the link they were e-mailed, or handed, chooses a password and lands
// in their workspace. The link carries a one-time token in its fragment, and
// nothing is asked of Auth until the button is pressed, so a mail scanner
// that opens the link spends nothing. The press opens the invited Login's
// session and sets its password (`acceptInvitation`, lib/api/session.ts); the
// access token hook has bound the Login to the invited User Account by then,
// and the person lands where `/me` says, as after any sign-in.
import Image from "next/image"
import { useRouter } from "next/navigation"
import { useState, useSyncExternalStore, type FormEvent } from "react"

import { useApiSession } from "@/components/platform/api-session-store"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { InvitationRefused, MINIMUM_PASSWORD_LENGTH } from "@/lib/api/auth"
import { afterSignIn, invitationTokenOf, SIGN_IN_PATH } from "@/lib/api/landing"

/** The address's fragment changing under the page: a link opened in a tab already here loads nothing, and only its fragment moves. */
const onFragmentChange = (notify: () => void) => {
  window.addEventListener("hashchange", notify)
  return () => window.removeEventListener("hashchange", notify)
}

const NO_TOKEN = "This invitation link is not complete. Open the link from your e-mail again, or ask the person who invited you to send a new one."

export function AcceptInvitation() {
  const router = useRouter()
  const { apiConfigured, passwordSignInAvailable, acceptInvitation, loadMe } = useApiSession()
  // The address's fragment, which the server's HTML cannot read: undefined until the page's scripts answer, null when the link carries no token.
  const hash = useSyncExternalStore(
    onFragmentChange,
    () => window.location.hash,
    () => null,
  )
  const token = hash === null ? undefined : invitationTokenOf(hash)
  const [error, setError] = useState("")
  // The link no longer opens anything: the form goes, since no password can be set through it.
  const [spent, setSpent] = useState(false)
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || typeof token !== "string") return
    const fields = new FormData(event.currentTarget)
    const password = String(fields.get("password") ?? "")
    if (password.length < MINIMUM_PASSWORD_LENGTH) return setError(`A password is at least ${MINIMUM_PASSWORD_LENGTH} characters`)
    if (password !== String(fields.get("confirmation") ?? "")) return setError("The password and its confirmation are not the same")
    setBusy(true)
    setError("")
    try {
      await acceptInvitation(token, password)
    } catch (caught) {
      if (caught instanceof InvitationRefused && caught.kind === "link") setSpent(true)
      setError(caught instanceof InvitationRefused ? caught.message : "The password could not be set")
      setBusy(false)
      return
    }
    // Signed in from here on: a landing `/me` could not give is /login's to say, with its Try again.
    try {
      router.replace(afterSignIn(await loadMe(), null))
    } catch {
      router.replace(SIGN_IN_PATH)
    }
  }

  const unavailable = !apiConfigured || !passwordSignInAvailable ? "Invitations are not used here." : token === null ? NO_TOKEN : spent ? error : null

  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/30 px-4 py-10">
      <div className="w-full max-w-md rounded-4xl border border-border bg-background px-6 pt-8 pb-6 shadow-2xl">
        <div className="flex flex-col items-center gap-1.5 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Image src="/logo-wrapper.png" alt="Waste" width={24} height={24} />
          </div>
          <h1 className="mt-2 text-xl font-semibold">Welcome to Waste</h1>
          {unavailable === null && <p className="text-sm text-muted-foreground">Choose a password to finish setting up your account.</p>}
        </div>

        {unavailable !== null ? (
          <div className="mt-6 space-y-3">
            <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive-foreground">
              {unavailable}
            </p>
            {apiConfigured && (
              <p className="text-center text-sm text-muted-foreground">
                Already chose a password?{" "}
                <a href={SIGN_IN_PATH} className="font-medium text-foreground underline underline-offset-4">
                  Sign in
                </a>
              </p>
            )}
          </div>
        ) : (
          <form method="post" onSubmit={(event) => void submit(event)} className="mt-6 space-y-3 rounded-xl border border-border bg-muted/10 p-4">
            <div className="space-y-1.5">
              <Label htmlFor="invitation-password">Password</Label>
              <Input id="invitation-password" name="password" type="password" autoComplete="new-password" aria-describedby="invitation-password-rule" required />
              <p id="invitation-password-rule" className="text-xs text-muted-foreground">
                At least {MINIMUM_PASSWORD_LENGTH} characters.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="invitation-confirmation">Confirm password</Label>
              <Input id="invitation-confirmation" name="confirmation" type="password" autoComplete="new-password" required />
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive-foreground">
                {error}
              </p>
            )}
            {/* Disabled until the address is read: the browser never sends the form itself, which would reload the page without its token. */}
            <Button type="submit" className="w-full" disabled={busy || token === undefined}>
              {busy ? "Setting your password…" : "Set password and sign in"}
            </Button>
          </form>
        )}
      </div>
    </main>
  )
}
