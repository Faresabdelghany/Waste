// The site's one piece of server code: a Vercel function that turns the
// contact form into an email through Resend. RESEND_API_KEY and
// CONTACT_EMAIL are set on the Vercel project and are never in this repository.

const limits = { name: 100, email: 200, phone: 40, message: 3000 }

function reply(status: number, message: string): Response {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } })
}

export async function POST(request: Request): Promise<Response> {
  const key = process.env.RESEND_API_KEY
  const to = process.env.CONTACT_EMAIL
  if (!key || !to) return reply(500, "The form is not set up.")

  // A browser always names the page a form was posted from.
  const origin = request.headers.get("origin")
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host")
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) return reply(403, "Please use the form on the site.")

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return reply(400, "The form could not be read.")
  }
  const field = (name: string) => {
    const value = form.get(name)
    return typeof value === "string" ? value.trim() : ""
  }

  // People never see this field, so whoever fills it is a robot.
  if (field("_honey")) return reply(200, "Thank you. Your message is sent.")

  const name = field("name").replace(/\s+/g, " ")
  const email = field("email")
  const phone = field("phone").replace(/\s+/g, " ")
  const message = field("message")
  const tooLong =
    name.length > limits.name || email.length > limits.email || phone.length > limits.phone || message.length > limits.message
  if (!name || !message || tooLong || !/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(email)) {
    return reply(400, "Please fill in your name, a valid email and a message.")
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        // Resend's shared sender reaches only the account's own address,
        // which is all this needs until the company has a domain.
        from: "Waste website <onboarding@resend.dev>",
        to: [to],
        reply_to: email,
        subject: `New walkthrough request from ${name}`,
        text: [`Name: ${name}`, `Email: ${email}`, `Phone: ${phone || "not given"}`, "", message].join("\n"),
      }),
      signal: AbortSignal.timeout(8_000),
    })
    if (!response.ok) {
      console.error("Resend refused the message", response.status, await response.text())
      return reply(502, "Your message could not be sent.")
    }
  } catch (error) {
    console.error("Resend did not answer", error)
    return reply(502, "Your message could not be sent.")
  }
  return reply(200, "Thank you. Your message is sent.")
}
