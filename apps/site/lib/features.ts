// The feature pages, in the order of a collection day. Terms and their
// definitions follow CONTEXT.md, the glossary: a page says Route Scheme,
// Container, Warehouse and Ticket as the product does.

import { type Screen, screens } from "./screens"

export type FeatureSlug =
  | "planning"
  | "execution"
  | "resources"
  | "resolution"

export interface Feature {
  slug: FeatureSlug
  /** The label in the navigation. */
  nav: string
  /** The step's name in the day, as the home page lists it. */
  step: string
  /** One sentence for the home page's sequence. */
  summary: string
  title: string
  lede: string
  sections: { heading: string; body: string }[]
  terms: { term: string; meaning: string }[]
  /** The office screen for this step, captured on the sample company. */
  screen: Screen
}

export const features: Feature[] = [
  {
    slug: "planning",
    screen: screens.scheme,
    nav: "Planning",
    step: "Plan",
    summary:
      "A Route Scheme holds the recurrence, the service days and the stops. Routes are generated from it, the same way every time.",
    title: "Plan the round once. Generate every day from it.",
    lede: "A Route Scheme is the recurring template for collection work: its area, its recurrence, its service days and the containers it serves. Waste generates dated Routes from it, so next Tuesday's round is never typed in by hand.",
    sections: [
      {
        heading: "Schemes that know the holidays",
        body: "A scheme reads its project's Holiday list. When a collection falls on a holiday, the scheme's own policy decides whether it is moved or skipped.",
      },
      {
        heading: "Collection Groups for each vehicle's work",
        body: "Inside a scheme, each Collection Group carries its own service days, waste fractions, vehicle and default driver. Generation writes one Route per group per day, so paper on Monday and residual on Thursday live in one scheme.",
      },
      {
        heading: "Seasons without a second scheme",
        body: "Garden waste weekly in summer and every other week in winter is one scheme with a Season. The cadence changes on the same days every year.",
      },
      {
        heading: "Stops that keep themselves current",
        body: "A Stop Matching Rule selects containers by waste fraction and vehicle type inside a Planning Area. A container placed tomorrow joins the next generation without anyone editing the scheme.",
      },
      {
        heading: "An order worth driving",
        body: "Each Route can hold a Plan: the stop order with the distance and duration of every leg, from the optimiser or from a dispatcher who knows the street. Service Windows and the driver's Shift are held, break included.",
      },
      {
        heading: "Changes with a start date",
        body: "Schemes are effective-dated. A change takes force on a day you choose, and Routes already dispatched stay as they were sent.",
      },
    ],
    terms: [
      { term: "Route Scheme", meaning: "The recurring template from which service work is generated." },
      { term: "Route", meaning: "A dated, executable unit of work assigned to vehicles and drivers." },
      { term: "Collection Group", meaning: "One unit of planning inside a scheme: days, fractions, vehicle and stops." },
      { term: "Planning Area", meaning: "A versioned geographic area used for route planning and service operations." },
      { term: "Plan", meaning: "The calculated stop order for one dated Route, with its legs and durations." },
    ],
  },
  {
    slug: "execution",
    screen: screens.route,
    nav: "Collection day",
    step: "Collect",
    summary:
      "The office dispatches, the driver starts the Route in the Driver App and records each Pickup, with or without signal.",
    title: "The driver's day, recorded as it happens.",
    lede: "Dispatch releases a planned Route to its driver. From then on the Driver App shows that driver their own Routes and nothing else, and every Pickup gets an outcome and its proof.",
    sections: [
      {
        heading: "Dispatch is a decision, on the record",
        body: "Dispatch needs a driver, marks the Route ready and freezes it against regeneration. Rescheduling, reassigning and cancelling are commands too, each kept in the Route's log.",
      },
      {
        heading: "It keeps working in the tunnel",
        body: "Every action the driver takes goes into a Command Queue on the device and stays there until the server has answered it. Losing signal loses nothing, and a command sent twice is applied once.",
      },
      {
        heading: "Proof of Service at the stop",
        body: "Time, place and a photo are recorded against the Pickup. A blocked gate or the wrong waste in the bin is an outcome with a reason, and a Contaminant Code where one applies.",
      },
      {
        heading: "The office sees the day move",
        body: "Live Routes show each Session: where the vehicle is, which stops are done, which device has gone quiet. Route Messages keep the office and the driver in one thread per Route.",
      },
      {
        heading: "Unloads and the weighbridge",
        body: "An Unload records what the vehicle tipped and where. A Weighbridge Ticket from the station is matched to the Route its vehicle was out on, or waits for the office to match it by hand.",
      },
      {
        heading: "Weights the office has reviewed",
        body: "The office approves, rejects or corrects each Unload's weight. A correction is a new Unload, so the weight first recorded is still there to read.",
      },
    ],
    terms: [
      { term: "Dispatch", meaning: "The office's release of a planned Route to execution." },
      { term: "Driver App", meaning: "The driver's app for assigned Routes, on Android and iOS." },
      { term: "Pickup", meaning: "One stop-level service action inside a dated Route." },
      { term: "Proof of Service", meaning: "Evidence that work occurred: time, GPS, photo, weight, signature." },
      { term: "Unload", meaning: "The vehicle disposing of its load at an Unloading Station, with weight evidence." },
    ],
  },
  {
    slug: "resources",
    screen: screens.containers,
    nav: "Containers and fleet",
    step: "Equip",
    summary:
      "Every container, vehicle and warehouse is on a ledger, so where a bin stands today is read from what happened to it.",
    title: "Know where every container stands, and why.",
    lede: "A container's state is never typed in. It is read from its Stock Movements: received into a Warehouse, issued to an address, returned, transferred, decommissioned. The fleet is kept the same way.",
    sections: [
      {
        heading: "Every movement is kept",
        body: "Receipt, issue, return, transfer, adjustment and decommission are appended, one movement each. In warehouse, in service, in maintenance or retired follows from them.",
      },
      {
        heading: "One placement at a time",
        body: "A Container Service Placement says where a container serves: the property, the waste fraction and how often it is emptied. Putting a container into service and creating its placement are one action.",
      },
      {
        heading: "What the driver needs to know at the address",
        body: "A Property holds its location, its access hours and its instructions for the driver, who reads them in the Driver App at the stop.",
      },
      {
        heading: "Warehouse stock you can trust",
        body: "Stock is counted from the movements against each Warehouse. Set a Stock Minimum per container type and the list shows what is below it.",
      },
      {
        heading: "Vehicles with compartments",
        body: "A Vehicle carries one or more compartments, each with a capacity for the fractions it takes. Planning only offers a vehicle work it can carry.",
      },
      {
        heading: "Maintenance by days, kilometres or hours",
        body: "A Maintenance Plan comes due by whichever limit is reached first. It shows as due soon, then overdue, and a completed Maintenance Order resets the count.",
      },
    ],
    terms: [
      { term: "Property", meaning: "A physical service address or cadastral location where service is delivered." },
      { term: "Container", meaning: "A physical bin, tank or unit tracked at a location, by container type and waste fraction." },
      { term: "Stock Movement", meaning: "An append-only record of receipt, issue, return, transfer, adjustment or decommission." },
      { term: "Warehouse", meaning: "A stock location for containers, spare parts or other inventory." },
      { term: "Depot", meaning: "An operational base for vehicles, drivers, route departure and return." },
      { term: "Vehicle", meaning: "A fleet resource with compartments, capacities and availability." },
    ],
  },
  {
    slug: "resolution",
    screen: screens.ticket,
    nav: "Tickets and alerts",
    step: "Resolve",
    summary:
      "A missed bin, a complaint or a silent device becomes a Ticket or an Alert with an owner and a due date.",
    title: "Every problem gets an owner and a due date.",
    lede: "A Ticket owns the resolution of a request, a complaint or a deviation. An Alert is a condition that needs attention now. Waste keeps the two apart, and links them when one leads to the other.",
    sections: [
      {
        heading: "Opened from where the problem is",
        body: "The office opens a Ticket, or a failed Pickup opens one on its own. A re-collection is a Route the Ticket names, so the fix is planned like any other work.",
      },
      {
        heading: "Your own Ticket Types",
        body: "Name the kinds of case you handle, with the fields each one needs. Each type keeps its kind's behaviour: the stop that answers it and the event that opens it.",
      },
      {
        heading: "Teams and queues",
        body: "A Ticket waits with a Team such as the container desk until someone takes it. Each project names a default Team per kind, so nothing lands unowned.",
      },
      {
        heading: "Due dates from your SLA Targets",
        body: "Set the hours a Ticket of each priority may take. Opening one sets its due date, and an open Ticket past it shows as overdue.",
      },
      {
        heading: "Alerts raised by rule",
        body: "A Route not started, a device gone silent, a licence running out, a Ticket overdue: each raises an Alert, which is acknowledged, resolved and linked to a Ticket where it needs one.",
      },
    ],
    terms: [
      { term: "Ticket", meaning: "A case that owns the resolution of a request, deviation, complaint, task or issue." },
      { term: "Alert", meaning: "A condition that requires attention or acknowledgement, and may link to a Ticket." },
      { term: "Team", meaning: "The people a Ticket waits with, such as the container desk." },
      { term: "SLA Target", meaning: "The hours a project gives a Ticket of a priority before it is due." },
    ],
  },
]

// The home page follows one container from the day it is placed to the day a
// problem with it is solved, which is not the order the navigation lists the
// pages in.
export const lifecycle: FeatureSlug[] = ["resources", "planning", "execution", "resolution"]

export function featureBySlug(slug: string): Feature | undefined {
  return features.find((feature) => feature.slug === slug)
}
