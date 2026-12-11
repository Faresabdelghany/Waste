// What the whole site shares. `contactEmail` stays null until the company's
// real address is decided: the contact page and every "Book a walkthrough"
// link read it from here and nowhere else, and name no address while it is
// null rather than one that would bounce.
export const site = {
  name: "Waste",
  title: "Waste — operations for waste and recycling services",
  description:
    "Plan the round, run the day and bill what happened. Waste is the operations platform for waste and recycling services: route schemes, dispatch, the driver's day, tickets, weighing and billing.",
  contactEmail: null as string | null,
} as const

export function walkthroughMailto(email: string): string {
  const subject = encodeURIComponent("A walkthrough of Waste")
  return `mailto:${email}?subject=${subject}`
}
