// Screens captured from the product itself, the web app and the Driver App,
// signed in to the sample company Kystbyen Renovation that `pnpm db:seed`
// loads. Each file is in public/screens; desktop captures are 1920×1200 and
// phone captures 780×1328.

export interface Screen {
  src: string
  kind: "desktop" | "phone"
  alt: string
  caption: string
}

export const sampleCompany = "Kystbyen Renovation"

const desktop = (src: string, alt: string, caption: string): Screen => ({ src, kind: "desktop", alt, caption })
const phone = (src: string, alt: string, caption: string): Screen => ({ src, kind: "phone", alt, caption })

export const screens = {
  route: desktop(
    "/screens/route.webp",
    "Route RC-1002 in Route Studio: eight stops, three completed and one failed as inaccessible, beside its assignment to Mads Jensen on vehicle WH-24 and its schedule.",
    "Route RC-1002 in Route Studio while it runs: each stop's status, the assignment and the schedule.",
  ),
  scheme: desktop(
    "/screens/scheme.webp",
    "The Route Scheme RS-Central · Week A: its project and planning area, the Danish public holidays it skips, a weekly recurrence on weekdays, and the planned assignment of its collection group.",
    "The Route Scheme RS-Central · Week A: holidays, recurrence and the collection group's planned assignment.",
  ),
  ticket: desktop(
    "/screens/ticket.webp",
    "Ticket T-1000, a high-priority missed collection at Jagtvej 101, opened via the Driver App with the driver's reason and note, linked to Route RC-1002.",
    "Ticket T-1000, opened by itself when the driver failed stop 3 as inaccessible, with the driver's note.",
  ),
  events: desktop(
    "/screens/events.webp",
    "Billable Events from the day's completed pickups: two ready with their amounts in Danish kroner, one blocked because its Agreement is still a draft.",
    "Billable Events from the completed pickups. One is held back because its Agreement is still a draft.",
  ),
  containers: desktop(
    "/screens/containers.webp",
    "The Containers register with 107 records: each container's ID, status, type, waste fraction, address and sensor.",
    "The Containers register: type, waste fraction, where each one stands and whether it has a sensor.",
  ),
  agreements: desktop(
    "/screens/agreements.webp",
    "Agreements and Subscriptions with 91 records: each Agreement's customer, payer, status and effective period.",
    "Agreements with their customer, payer, status and effective period.",
  ),
  driverRoute: phone(
    "/screens/driver-top.webp",
    "The Driver App on a phone: Route RC-1002, active, with Navigate, Pause, Record unload, Report a problem and End route, and the first stop completed.",
    "The driver's route on the phone.",
  ),
  driverStops: phone(
    "/screens/driver-stops.webp",
    "Two stops in the Driver App: stop 2 completed, stop 3 failed as inaccessible, each with Scan container, Problem, Note, Weight, Fill and Signature.",
    "A completed stop and a failed one.",
  ),
} satisfies Record<string, Screen>
