// Screens captured from the office web app, signed in to the sample company
// Kystbyen Renovation that `pnpm db:seed` loads, with a Route driven through
// part of its day. Each file is in public/screens, 1920×1200. The Driver App
// is native and has no capture here yet: the home page shows an example.

export interface Screen {
  src: string
  alt: string
  caption: string
}

export const sampleCompany = "Kystbyen Renovation"

const desktop = (src: string, alt: string, caption: string): Screen => ({ src, alt, caption })

export const screens = {
  route: desktop(
    "/screens/route.webp",
    "Route RC-1002 in Route Studio: eight stops, three completed and one failed as inaccessible, beside its assignment to Mads Jensen on vehicle WH-24 and its schedule.",
    "Route RC-1002 in Route Studio while it runs: each stop's status, the assignment and the schedule.",
  ),
  scheme: desktop(
    "/screens/scheme.webp",
    "The Route Scheme RS-Central and its collection group Week A: its project and planning area, the Danish public holidays it skips, a weekly recurrence on weekdays, and the planned assignment of its collection group.",
    "The Route Scheme RS-Central and its collection group Week A: holidays, recurrence and the collection group's planned assignment.",
  ),
  ticket: desktop(
    "/screens/ticket.webp",
    "Ticket T-1000, a high-priority missed collection at Jagtvej 101, opened when the driver failed the stop, with the driver's reason and note, linked to Route RC-1002.",
    "Ticket T-1000, opened by itself when the driver failed stop 3 as inaccessible, with the driver's note.",
  ),
  events: desktop(
    "/screens/events.webp",
    "Billable Events from the day's completed pickups: two ready with their amounts in Danish kroner, one blocked because its Agreement is still a draft.",
    "Billable Events from the completed pickups. One is held back because its Agreement is still a draft.",
  ),
  containers: desktop(
    "/screens/containers.webp",
    "The Containers register with 107 records: each container's ID, status, type, waste fraction, address and next collection.",
    "The Containers register: type, waste fraction, where each one stands and when it is next collected.",
  ),
  agreements: desktop(
    "/screens/agreements.webp",
    "Agreements and Subscriptions with 91 records: each Agreement's customer, payer, status and effective period.",
    "Agreements with their customer, payer, status and effective period.",
  ),
} satisfies Record<string, Screen>
