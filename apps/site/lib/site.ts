// What the whole site shares. `contactEmail` is a placeholder until the
// company's real address is known: the contact page and every "Book a
// walkthrough" link read it from here and nowhere else.
export const site = {
  name: "Waste",
  title: "Waste — operations for waste and recycling services",
  description:
    "Plan the round, run the day and bill what happened. Waste is the operations platform for waste and recycling services: route schemes, dispatch, the driver's day, tickets, weighing and billing.",
  contactEmail: "hello@example.com",
} as const

export function walkthroughMailto(): string {
  const subject = encodeURIComponent("A walkthrough of Waste")
  return `mailto:${site.contactEmail}?subject=${subject}`
}
