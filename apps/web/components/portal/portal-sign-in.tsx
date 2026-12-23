"use client"

// The citizen portal's sign-in (#382): a Customer's Portal Account signs in
// by a magic link, never a password. The address is sent to Auth, which
// e-mails a link back to this page; the page then opens the session the
// link's fragment carries and lands on /portal. Auth answers the same for an
// address with no Login as for one with, and so does this page, so it never
// says who holds an account. Where the Pilot's portal Logins and their mail
// come from is the owner's to decide (#382): this page asks Auth and no one
// else.
import Image from "next/image"
import { useRouter } from "next/navigation"
import { useEffect, useState, type FormEvent } from "react"

import { useApiSession } from "@/components/platform/api-session-store"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SignInRefused, sessionOfRedirect } from "@/lib/api/auth"
import { LINK_SENT, linkRefusedSentence, PORTAL_PATH, PORTAL_SIGN_IN_PATH } from "@/lib/api/portal-session"

export function PortalSignIn() {
  const router = useRouter()
  const { hydrated, session, portal, ended, apiConfigured, passwordSignInAvailable, requestSignInLink, adopt } = useApiSession()
  const [sent, setSent] = useState(false)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  // The link came back: open its session, or say why Auth refused it, and take the tokens out of the address either way.
  useEffect(() => {
    if (!hydrated) return
    const outcome = sessionOfRedirect(window.location.hash)
    if (outcome === null) return
    window.history.replaceState(null, "", PORTAL_SIGN_IN_PATH)
    adopt("session" in outcome ? outcome : { refused: linkRefusedSentence(outcome.refused) })
  }, [hydrated, adopt])

  useEffect(() => {
    if (hydrated && portal) router.replace(PORTAL_PATH)
  }, [hydrated, portal, router])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim()
    setBusy(true)
    setError("")
    try {
      await requestSignInLink(email, `${window.location.origin}${PORTAL_SIGN_IN_PATH}`)
      setSent(true)
    } catch (caught) {
      setError(caught instanceof SignInRefused ? caught.message : "The link could not be asked for")
    } finally {
      setBusy(false)
    }
  }

  // A link Auth refused, or a session the API's account refusal ended (a Portal Account deactivated).
  const refusal = session === null && ended?.reason === "refused" ? ended.detail : null

  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/30 px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border border-border bg-background px-6 pt-8 pb-6 shadow-2xl">
        <div className="flex flex-col items-center gap-1.5 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Image src="/logo-wrapper.png" alt="Waste" width={24} height={24} />
          </div>
          <h1 className="mt-2 text-xl font-semibold">Sign in to the customer portal</h1>
          <p className="text-sm text-muted-foreground">We e-mail you a link that signs you in. No password is needed.</p>
        </div>

        {refusal !== null && (
          <p role="alert" className="mt-6 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive-foreground">
            {refusal}
          </p>
        )}

        {!apiConfigured || !passwordSignInAvailable ? (
          <p role="alert" className="mt-6 text-sm text-destructive-foreground">
            The portal&apos;s sign-in is not configured here.
          </p>
        ) : hydrated && session !== null && !portal ? (
          <p className="mt-6 text-sm text-muted-foreground">You are signed in to Waste&apos;s office. Sign out there to sign in as a customer.</p>
        ) : sent ? (
          <div className="mt-6 space-y-3 rounded-xl border border-border bg-muted/10 p-4">
            <p className="text-sm" role="status">
              {LINK_SENT}
            </p>
            <Button type="button" variant="outline" className="w-full" onClick={() => setSent(false)}>
              Use another address
            </Button>
          </div>
        ) : (
          <form method="post" onSubmit={submit} className="mt-6 space-y-3 rounded-xl border border-border bg-muted/10 p-4">
            <div className="space-y-1.5">
              <Label htmlFor="portal-email">E-mail</Label>
              <Input id="portal-email" name="email" type="email" autoComplete="email" required />
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive-foreground">
                {error}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={busy || !hydrated}>
              {busy ? "Sending…" : "E-mail me a sign-in link"}
            </Button>
          </form>
        )}
      </div>
    </main>
  )
}
