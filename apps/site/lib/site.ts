// What the whole site shares. The contact page, the footer and every
// "Book a walkthrough" link read the address and the number from here and
// nowhere else.
export const site = {
  name: "Waste",
  title: "Waste — operations for waste and recycling services",
  description:
    "Plan the round, run the day and bill what happened. Waste is the operations platform for waste and recycling services: route schemes, dispatch, the driver's day, tickets, weighing and billing.",
  contactEmail: "fares4389@gmail.com",
  contactPhone: { display: "+20 100 790 5654", dial: "+201007905654" },
} as const

/** The sections of the home page that the header and the footer link to. */
export const homeSections = [
  { id: "about", label: "About" },
  { id: "lifecycle", label: "How it works" },
  { id: "people", label: "Who it’s for" },
] as const
