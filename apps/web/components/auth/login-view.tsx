"use client"

import Image from "next/image"
import { useRouter } from "next/navigation"
import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react"
import { ArrowRight } from "@phosphor-icons/react/dist/ssr"

import { useApiSession } from "@/components/platform/api-session-store"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SignInRefused } from "@/lib/api/auth"
import { afterSignIn, carriesNext, FORGOT_PASSWORD_PATH, SIGN_IN_PATH } from "@/lib/api/landing"
import { isAccountRefusal, isApiProblem, problemSentence } from "@/lib/api/problem"
import { PhoneOnlyAccount } from "@/lib/api/phone-only"
import { whoOf } from "@/lib/api/session"
import { DEMO_ACCOUNTS } from "@/lib/data/demo-accounts"

/**
 * Where a password sign-in lands in fixture mode, which has no `/me` to ask:
 * the first demo account's home, the operations workspace.
 */
const FIXTURE_SIGNED_IN_HOME = DEMO_ACCOUNTS[0].homePath

// Two faces. With the adapter on — the Pilot (Issue #150) — the password form
// is all there is: the person lands where `/me` says (a Service Provider's account on its workspace, everyone else
// on operations) or back on the page the gate
// sent them from (`?next=`), and a session the account's refusal ended is
// explained here in the words of whoever refused it. With the adapter off,
// the account picker stays as it was: a demo account signs in without a
// password and every module reads its fixtures, and a password form beside
// it signs a real account in when a Supabase project is configured
// (lib/api/config.ts; Issue #81).
//
// Nobody is asked to continue. A person who has just signed in keeps the form,
// its button saying so, until their page opens; a person who comes to /login
// with a session already is taken to their landing at once, behind one quiet
// line. The signed-in card, with its Try again and its Sign out, is only what
// is left when `/me` could not be read: the one case in which there is
// something to decide.
export function LoginView() {
  const router = useRouter()
  const { session, hydrated, ended, apiConfigured, passwordSignInAvailable, signIn, signOut, loadMe } = useApiSession()
  const [landing, setLanding] = useState(false)
  const [landingError, setLandingError] = useState("")
  // True from the form's submit until its landing has failed: the form stays on screen meanwhile.
  const [submitting, setSubmitting] = useState(false)
  const who = session === null ? null : whoOf(session)

  // A session that ends here — refused right after sign-in, or signed out on
  // the card — carries no `next` (lib/api/landing.ts): the next person to
  // sign in on this screen lands by their own `/me`.
  useEffect(() => {
    if (session !== null || carriesNext(ended)) return
    if (new URLSearchParams(window.location.search).has("next")) router.replace(SIGN_IN_PATH)
  }, [session, ended, router])

  /** Goes where `/me` lands the person; false when it could not, which the card then says. */
  const land = async (): Promise<boolean> => {
    if (!apiConfigured) {
      router.push(FIXTURE_SIGNED_IN_HOME)
      return true
    }
    setLanding(true)
    setLandingError("")
    try {
      const me = await loadMe()
      router.replace(afterSignIn(me, new URLSearchParams(window.location.search).get("next")))
      return true
    } catch (caught) {
      // An account refusal has ended the session, and `ended` says why below;
      // anything else is said on the card, and Try again asks again.
      setLandingError(landingFailure(caught))
      setSubmitting(false)
      return false
    } finally {
      setLanding(false)
    }
  }

  // A session that is already here when /login opens lands by itself. The
  // form's own sign-in lands through `land`, and a landing that failed waits
  // for the person on the card.
  useEffect(() => {
    if (!apiConfigured || !hydrated || who === null || submitting || landingError !== "") return
    let current = true
    loadMe().then(
      (me) => {
        if (current) router.replace(afterSignIn(me, new URLSearchParams(window.location.search).get("next")))
      },
      (caught: unknown) => {
        if (current) setLandingError(landingFailure(caught))
      },
    )
    return () => {
      current = false
    }
  }, [apiConfigured, hydrated, who, submitting, landingError, loadMe, router])

  const signedIn = hydrated && session !== null
  // On the Pilot a session with nothing wrong is on its way to its landing: no card, no choice.
  const opening = signedIn && !submitting && apiConfigured && landingError === ""

  const refusal = session === null && ended?.reason === "refused" ? ended.detail : null
  // The API's account refusal only: Auth refuses a refresh for many reasons — a token revoked by a sign-out elsewhere — and says why itself.
  const accountRefused = session === null && ended?.reason === "refused" && ended.by === "api"

  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/30 px-4 py-10">
      <div className="w-full max-w-md overflow-hidden rounded-4xl border border-border bg-background shadow-2xl">
        <div className="px-6 pt-8 pb-6">
          <div className="flex flex-col items-center gap-1.5 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground">
              <Image src="/logo-wrapper.png" alt="Waste" width={24} height={24} />
            </div>
            <h1 className="mt-2 text-xl font-semibold">Sign in to Waste</h1>
          </div>

          {refusal !== null && (
            <>
              <p role="alert" aria-describedby={accountRefused ? "login-refusal-help" : undefined} className="mt-6 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive-foreground">
                {refusal}
              </p>
              {/* The API's sentence is accurate and no help on its own: a deactivated account is the office's to restore (#261). */}
              {accountRefused && (
                <p id="login-refusal-help" className="mt-2 text-sm text-muted-foreground">
                  If you signed in here before, your account may have been deactivated. Ask your office to restore it.
                </p>
              )}
            </>
          )}

          {apiConfigured && !passwordSignInAvailable && (
            <p role="alert" className="mt-6 text-sm text-destructive-foreground">
              Password sign-in is not configured: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.
            </p>
          )}

          {passwordSignInAvailable && (
            <div className="mt-6">
              {opening ? (
                <Opening />
              ) : signedIn && !submitting ? (
                <SignedIn
                  email={session.email}
                  busy={landing}
                  retry={apiConfigured}
                  error={landingError}
                  onContinue={() => void land()}
                  onSignOut={() => {
                    setLandingError("")
                    void signOut()
                  }}
                />
              ) : (
                <PasswordSignIn
                  forgotten={apiConfigured}
                  onSignIn={async (email, password) => {
                    setSubmitting(true)
                    try {
                      await signIn(email, password)
                    } catch (caught) {
                      setSubmitting(false)
                      throw caught
                    }
                  }}
                  onSignedIn={land}
                />
              )}
            </div>
          )}

          {!apiConfigured && (
            <div className="mt-6 space-y-2">
              {passwordSignInAvailable && (
                <p className="px-1 text-sm font-medium text-muted-foreground">Demo accounts</p>
              )}
              {DEMO_ACCOUNTS.map((account) => (
                <Button variant="unstyled"
                  key={account.id}
                  type="button"
                  className="group flex w-full cursor-pointer items-center gap-3 rounded-xl border border-border bg-muted/20 p-3 text-left transition-colors hover:bg-muted/60"
                  onClick={() => router.push(account.homePath)}
                >
                  <Avatar className="h-9 w-9">
                    {account.avatarSrc && <AvatarImage src={account.avatarSrc} />}
                    <AvatarFallback className="bg-sidebar-accent text-xs text-sidebar-accent-foreground">
                      {account.initials}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{account.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{account.detail}</p>
                    <p className="truncate text-xs text-muted-foreground/70">{account.email}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-xs text-muted-foreground/80">{account.viewLabel}</span>
                    <ArrowRight className="h-4 w-4 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5" />
                  </div>
                </Button>
              ))}
            </div>
          )}
        </div>

        {!apiConfigured && (
          <div className="border-t border-border/70 bg-muted/40 px-6 py-4 text-center text-xs text-muted-foreground">
            Demo environment — accounts sign in without a password.
          </div>
        )}
      </div>
    </main>
  )
}

/** What the card says when `/me` could not be read; nothing for an account refusal or a driver's account, which ends the session and is said above the form. */
function landingFailure(caught: unknown): string {
  if (caught instanceof PhoneOnlyAccount) return ""
  if (isApiProblem(caught)) return isAccountRefusal(caught.problem) ? "" : problemSentence(caught.problem)
  return "Waste could not read your account"
}

const noSubscription = () => () => {}

/** False in the server's HTML and while it hydrates, true once the page's scripts answer it. */
const useHydrated = () =>
  useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  )

// The fields are read from the form when it is sent, never from state: what a
// person or a password manager typed before the page hydrated is in the DOM
// alone (#659). Until then the button is disabled, so the browser never sends
// the form itself, which would reload /login empty.
function PasswordSignIn({ onSignIn, onSignedIn, forgotten }: { onSignIn: (email: string, password: string) => Promise<unknown>; onSignedIn: () => Promise<boolean>; /** Whether a forgotten password is chosen again by mail here (ADR-0018): on the Pilot, never in fixture mode. */ forgotten: boolean }) {
  const hydrated = useHydrated()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    const email = String(fields.get("email") ?? "").trim()
    const password = String(fields.get("password") ?? "")
    setBusy(true)
    setError("")
    try {
      await onSignIn(email, password)
    } catch (caught) {
      setError(caught instanceof SignInRefused ? caught.message : "Sign-in failed")
      setBusy(false)
      return
    }
    // On its way to the person's page the button keeps saying so; a landing that failed gives the form back.
    if (!(await onSignedIn())) setBusy(false)
  }

  return (
    <form method="post" onSubmit={submit} className="space-y-3 rounded-xl border border-border bg-muted/10 p-4">
      <div className="space-y-1.5">
        <Label htmlFor="login-email">E-mail</Label>
        <Input
          id="login-email"
          name="email"
          type="email"
          autoComplete="username"
          required
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="login-password">Password</Label>
        <Input
          id="login-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive-foreground">
          {error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={busy || !hydrated}>
        {busy ? "Signing in…" : "Sign in"}
      </Button>
      {forgotten && (
        <p className="text-center text-sm">
          <a href={FORGOT_PASSWORD_PATH} className="text-muted-foreground underline underline-offset-4 hover:text-foreground">
            Forgot password?
          </a>
        </p>
      )}
    </form>
  )
}

/** One quiet line while a session that is already here is taken to its landing. */
function Opening() {
  return (
    <p role="status" className="py-6 text-center text-sm text-muted-foreground">
      Opening Waste…
    </p>
  )
}

// What is left when the landing could not be read (or, in fixture mode with a
// real session, where there is no `/me` to land by): the person tries again or
// signs out.
function SignedIn({ email, busy, retry, error, onContinue, onSignOut }: { email: string | null; busy: boolean; retry: boolean; error: string; onContinue: () => void; onSignOut: () => void }) {
  return (
    <div className="space-y-3 rounded-xl border border-border bg-muted/10 p-4">
      <p className="text-sm">Signed in{email ? ` as ${email}` : ""}.</p>
      {error && (
        <p role="alert" className="text-sm text-destructive-foreground">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="button" className="flex-1" onClick={onContinue} disabled={busy}>
          {busy ? "Opening Waste…" : retry ? "Try again" : "Sign in"}
        </Button>
        <Button type="button" variant="outline" onClick={onSignOut}>
          Sign out
        </Button>
      </div>
    </div>
  )
}
