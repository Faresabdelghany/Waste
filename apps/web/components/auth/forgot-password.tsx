"use client"

// Where a person who forgot their password asks for the link to choose a new
// one (ADR-0018), public. Auth e-mails it, and its link opens /reset-password
// (choose-password-by-link.tsx). The page says the same whether the address
// has a Login or not, so it never tells who holds an account; only a request
// that itself failed is said, so nobody waits on a mail that is not coming.
import Image from "next/image"
import { useState, useSyncExternalStore, type FormEvent } from "react"

import { useApiSession } from "@/components/platform/api-session-store"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SignInRefused } from "@/lib/api/auth"
import { SIGN_IN_PATH } from "@/lib/api/landing"

const noSubscription = () => () => {}

export function ForgotPassword() {
  const { apiConfigured, passwordSignInAvailable, requestPasswordReset } = useApiSession()
  // False in the server's HTML: the button waits for the page's scripts, so the browser never sends the form itself.
  const hydrated = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  )
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  /** The address a link was asked for, once Auth has taken the request. */
  const [asked, setAsked] = useState<string | null>(null)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim()
    setBusy(true)
    setError("")
    try {
      await requestPasswordReset(email)
      setAsked(email)
    } catch (caught) {
      setError(caught instanceof SignInRefused ? caught.message : "The link could not be asked for")
    } finally {
      setBusy(false)
    }
  }

  const available = apiConfigured && passwordSignInAvailable

  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/30 px-4 py-10">
      <div className="w-full max-w-md rounded-4xl border border-border bg-background px-6 pt-8 pb-6 shadow-2xl">
        <div className="flex flex-col items-center gap-1.5 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Image src="/logo-wrapper.png" alt="Waste" width={24} height={24} />
          </div>
          <h1 className="mt-2 text-xl font-semibold">Forgot your password?</h1>
          {available && asked === null && <p className="text-sm text-muted-foreground">Enter your e-mail and we will send you a link to choose a new one.</p>}
        </div>

        {!available ? (
          <p role="alert" className="mt-6 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive-foreground">
            Passwords are not chosen here.
          </p>
        ) : asked !== null ? (
          <p role="status" className="mt-6 rounded-xl border border-border bg-muted/10 p-4 text-sm">
            If {asked} has an account, a link to choose a new password is on its way. It works once and for a limited time. Look in your spam folder if it has not arrived in a few minutes.
          </p>
        ) : (
          <form method="post" onSubmit={(event) => void submit(event)} className="mt-6 space-y-3 rounded-xl border border-border bg-muted/10 p-4">
            <div className="space-y-1.5">
              <Label htmlFor="forgot-email">E-mail</Label>
              <Input id="forgot-email" name="email" type="email" autoComplete="username" required />
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive-foreground">
                {error}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={busy || !hydrated}>
              {busy ? "Sending…" : "E-mail me a link"}
            </Button>
          </form>
        )}

        <p className="mt-4 text-center text-sm text-muted-foreground">
          <a href={SIGN_IN_PATH} className="font-medium text-foreground underline underline-offset-4">
            Back to sign in
          </a>
        </p>
      </div>
    </main>
  )
}
