"use client"

import { useState, type FormEvent } from "react"
import { site } from "@/lib/site"

// The site is static, so FormSubmit turns a submission into an email. The
// first one ever sent to an address only asks that address to activate it.
// Without script the form posts to the same service as a normal page.
const endpoint = `https://formsubmit.co/${site.contactEmail}`
const ajaxEndpoint = `https://formsubmit.co/ajax/${site.contactEmail}`

type Status = "idle" | "sending" | "sent" | "failed"

async function deliver(form: HTMLFormElement): Promise<boolean> {
  try {
    const response = await fetch(ajaxEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(Object.fromEntries(new FormData(form))),
      // FormSubmit sends the email before it answers, which has taken 45 s.
      signal: AbortSignal.timeout(90_000),
    })
    const result = (await response.json()) as { success?: string | boolean }
    return response.ok && String(result.success) === "true"
  } catch {
    return false
  }
}

export function ContactForm() {
  const [status, setStatus] = useState<Status>("idle")

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    setStatus("sending")
    setStatus((await deliver(form)) ? "sent" : "failed")
  }

  if (status === "sent") {
    return (
      <p className="form__sent" role="status">
        Thank you. Your message is sent, and we will get back to you.
      </p>
    )
  }

  return (
    <form className="form" action={endpoint} method="POST" onSubmit={submit}>
      <input type="hidden" name="_subject" value="New walkthrough request from the Waste website" />
      <input className="form__trap" type="text" name="_honey" tabIndex={-1} autoComplete="off" aria-hidden="true" />
      <label>
        Name
        <input name="name" autoComplete="name" required maxLength={100} />
      </label>
      <label>
        Email
        <input name="email" type="email" autoComplete="email" required maxLength={200} />
      </label>
      <label className="form__wide">
        <div>
          Phone <span>(optional)</span>
        </div>
        <input name="phone" type="tel" autoComplete="tel" maxLength={40} />
      </label>
      <label className="form__wide">
        Message
        <textarea name="message" rows={4} required maxLength={3000} />
      </label>
      <button className="pill pill--ink pill--plain" type="submit" disabled={status === "sending"}>
        {status === "sending" ? "Sending…" : "Send message"}
      </button>
      {status === "sending" ? (
        <p className="form__wide" role="status">
          This can take up to a minute. Please keep this page open.
        </p>
      ) : null}
      {status === "failed" ? (
        <p className="form__wide form__failed" role="alert">
          Your message could not be sent. Please write to{" "}
          <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a> instead.
        </p>
      ) : null}
    </form>
  )
}
