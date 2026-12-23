// The feature pages, in the order of a collection day. Terms and their
// definitions follow CONTEXT.md, the glossary: a page says Route Scheme,
// Agreement, Warehouse and Ticket as the product does.

import { type Screen, screens } from "./screens"

export type FeatureSlug =
  | "planning"
  | "execution"
  | "resources"
  | "resolution"
  | "billing"
  | "customers"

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
  /** The coloured ground the page's product screen stands on. */
  ground: "forest" | "clay" | "stone"
  /** Captures of the product for this step, from the sample company. */
  screens: Screen[]
}

export const features: Feature[] = [
  {
    slug: "planning",
    ground: "forest",
    screens: [screens.scheme],
    nav: "Planning",
    step: "Plan",
    summary:
      "A Route Scheme holds the recurrence, the service days and the stops. Routes are generated from it, the same way every time.",
    title: "Plan the round once. Generate every day from it.",
    lede: "A Route Scheme is the recurring template for collection work: its area, its calendar, its service days and the containers it serves. Waste generates dated Routes from it, so next Tuesday's round is never typed in by hand.",
    sections: [
      {
        heading: "Schemes that know the calendar",
        body: "A scheme reads its project's Collection Calendar and Holiday list. When a collection falls on a holiday it is moved or skipped by the scheme's own policy, and the resident's calendar shows which.",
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
    ground: "clay",
    screens: [screens.route, screens.driverRoute, screens.driverStops],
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
        heading: "Fill Estimates that pay back",
        body: "The driver notes how full each container was. Over time that becomes a Right-sizing Proposal: a smaller bin or fewer collections, changed only when the office approves it.",
      },
    ],
    terms: [
      { term: "Dispatch", meaning: "The office's release of a planned Route to execution." },
      { term: "Driver App", meaning: "The driver's restricted surface for assigned Routes. In the pilot it is a browser page." },
      { term: "Pickup", meaning: "One stop-level service action inside a dated Route." },
      { term: "Proof of Service", meaning: "Evidence that work occurred: time, GPS, photo, weight, signature." },
      { term: "Unload", meaning: "The vehicle disposing of its load at an Unloading Station, with weight evidence." },
    ],
  },
  {
    slug: "resources",
    ground: "stone",
    screens: [screens.containers],
    nav: "Containers and fleet",
    step: "Equip",
    summary:
      "Every container, vehicle and warehouse is on a ledger, so where a bin stands today is read from what happened to it.",
    title: "Know where every container stands, and why.",
    lede: "A container's state is never typed in. It is read from its Stock Movements: received into a Warehouse, issued to an address, returned, transferred, decommissioned. The fleet is kept the same way.",
    sections: [
      {
        heading: "A ledger, not a status field",
        body: "Receipt, issue, return, transfer, adjustment and decommission are appended, one movement each. In warehouse, in service, in maintenance or retired follows from them.",
      },
      {
        heading: "One placement at a time",
        body: "A Container Service Placement says where a container serves: the property or Shared Collection Point, the Agreement, the product and the waste fraction. Putting a container into service and creating its placement are one action.",
      },
      {
        heading: "Warehouse stock you can trust",
        body: "Stock is counted from the movements against each Warehouse. Set a Stock Minimum per container type and the list shows what is below it.",
      },
      {
        heading: "Sensors on the bins that need them",
        body: "Pair a Sensor with a container and its Fill Readings arrive on a ledger of their own. Past the threshold you set, the container raises an Alert.",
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
      { term: "Container", meaning: "A physical bin, tank or unit tracked at a location, by container type and waste fraction." },
      { term: "Stock Movement", meaning: "An append-only record of receipt, issue, return, transfer, adjustment or decommission." },
      { term: "Warehouse", meaning: "A stock location for containers, spare parts or other inventory." },
      { term: "Depot", meaning: "An operational base for vehicles, drivers, route departure and return." },
      { term: "Vehicle", meaning: "A fleet resource with compartments, capacities and availability." },
    ],
  },
  {
    slug: "resolution",
    ground: "forest",
    screens: [screens.ticket],
    nav: "Tickets and alerts",
    step: "Resolve",
    summary:
      "A missed bin, a complaint or a silent device becomes a Ticket or an Alert with an owner and a due date.",
    title: "Every problem gets an owner and a due date.",
    lede: "A Ticket owns the resolution of a request, a complaint or a deviation. An Alert is a condition that needs attention now. Waste keeps the two apart, and links them when one leads to the other.",
    sections: [
      {
        heading: "Opened from where the problem is",
        body: "The office opens a Ticket, a customer opens one in the portal, or a failed Pickup opens one on its own. A re-collection is a Route the Ticket names, so the fix is planned like any other work.",
      },
      {
        heading: "Your own Ticket Types",
        body: "Name the kinds of case you handle, with the fields each one needs. Each type keeps its kind's behaviour: the stop that answers it, the event that opens it and how it is charged.",
      },
      {
        heading: "Teams and queues",
        body: "A Ticket waits with a Team such as customer service or the container desk until someone takes it. Each project names a default Team per kind, so nothing lands unowned.",
      },
      {
        heading: "Due dates from your SLA Targets",
        body: "Set the hours a Ticket of each priority may take. Opening one sets its due date, and an open Ticket past it shows as overdue.",
      },
      {
        heading: "Alerts raised by rule",
        body: "A Route not started, a device gone silent, a licence running out, a container past its fill threshold: each raises an Alert, which is acknowledged, resolved and linked to a Ticket where it needs one.",
      },
      {
        heading: "Customers kept informed",
        body: "When something happens to a customer — a booking confirmed, a Route running late, a reply on their Ticket — a Customer Notice is written from your Message Template and kept on the delivery log. Service messages respect the consent the customer gave.",
      },
    ],
    terms: [
      { term: "Ticket", meaning: "A case that owns the resolution of a request, deviation, complaint, task or issue." },
      { term: "Alert", meaning: "A condition that requires attention or acknowledgement, and may link to a Ticket." },
      { term: "Team", meaning: "The people a Ticket waits with, such as customer service." },
      { term: "SLA Target", meaning: "The hours a project gives a Ticket of a priority before it is due." },
      { term: "Customer Notice", meaning: "A message a project sends a customer when something happens to them." },
    ],
  },
  {
    slug: "billing",
    ground: "clay",
    screens: [screens.events],
    nav: "Billing",
    step: "Bill",
    summary:
      "Completed work becomes Billable Events, a Billing Run turns them into Invoices, and service providers are settled for what they did.",
    title: "Bill what happened, and show how the price was reached.",
    lede: "Completed work becomes Billable Events. A Billing Run turns them into Invoices, one per payer and currency, and each line can be traced back to the Pickup, the weight or the day of hire behind it.",
    sections: [
      {
        heading: "Price Lists that explain themselves",
        body: "Prices are effective-dated rows with their conditions and Quantity Tiers. Ask what a product costs a customer on a day and the answer names the row that applied.",
      },
      {
        heading: "Charged by the emptying, the day or the tonne",
        body: "A Hire charges each container for the days it stands on site, Free Days excluded. A Weight Charge shares an Unload's approved net weight among the stops the vehicle carried.",
      },
      {
        heading: "A Billing Run you can preview",
        body: "See what a run would invoice before it issues anything. A mistake is corrected with a credit note under the Invoice, never by editing it.",
      },
      {
        heading: "Indexation as new rows",
        body: "Apply index ends each price in force on the day and writes its successor, which names the row it came from. Last year's Invoice still reads last year's price.",
      },
      {
        heading: "Weights reviewed before they are charged",
        body: "The office approves, rejects or corrects each Unload's weight. Only an approved weight reaches an Invoice.",
      },
      {
        heading: "Settlements for service providers",
        body: "Haulers work inside the Service Areas they were awarded. A Settlement calculates what is due to or from each one for the period, and is closed when both sides agree.",
      },
    ],
    terms: [
      { term: "Billable Event", meaning: "A validated occurrence that is eligible to become an invoice line." },
      { term: "Billing Run", meaning: "A controlled batch that converts eligible Billable Events into Invoices." },
      { term: "Price List", meaning: "An effective-dated set of explainable pricing rules and price rows." },
      { term: "Service Area", meaning: "A geographic and service responsibility awarded to a service provider." },
      { term: "Settlement", meaning: "The period calculation of amounts due to or from a service provider." },
    ],
  },
  {
    slug: "customers",
    ground: "stone",
    screens: [screens.agreements],
    nav: "Customers and residents",
    step: "Serve",
    summary:
      "Customers, their properties and Agreements are effective-dated, and residents find their Collection Day without calling.",
    title: "Serve the customer who is there today.",
    lede: "People move, sell and change what they need. Waste keeps Customers, Properties and Agreements effective-dated, so the right person is served and billed on every day, including the ones already past.",
    sections: [
      {
        heading: "Who is what to a property",
        body: "A Party says what a Customer is to a Property — owner, payer, tenant, administrator or service contact — from a day until a day. One customer can hold several roles at one address.",
      },
      {
        heading: "A Move is one action",
        body: "When a Property changes occupant, the outgoing customer's Subscriptions end and the incoming customer takes a new Agreement with the same products. The containers stay where they stand.",
      },
      {
        heading: "Applications and Decisions",
        body: "An exemption, a pause, a shared bin or assisted collection arrives as an Application. The office's Decision is recorded with its period and how to appeal, and is never rewritten.",
      },
      {
        heading: "Bulky waste by booking",
        body: "A customer books a Bulky Booking on a day of the area's Bulky Schedule. Each day has a set number of slots, and the booking is charged to the customer's Agreement.",
      },
      {
        heading: "A public Collection Day calendar",
        body: "Publish a project and residents can look up their address, see their coming Collection Days with holiday changes marked, and subscribe to the calendar feed.",
      },
      {
        heading: "Drop-off Points and recycling centres",
        body: "Show recycling centres and bring banks on the public map with the fractions they take and their opening hours. At the gate, Site Visits are admitted by plate or card and charged by your Visit Rule.",
      },
    ],
    terms: [
      { term: "Customer", meaning: "A person or organization that receives or finances a service." },
      { term: "Property", meaning: "A physical service address or cadastral location where service is delivered." },
      { term: "Agreement", meaning: "An effective-dated commercial or service entitlement between the company and a customer." },
      { term: "Subscription", meaning: "A recurring customer entitlement to a product or collection service under an Agreement." },
      { term: "Collection Day", meaning: "A day a property's containers are collected, as generation plans it." },
    ],
  },
]

// The home page follows one service from the day it is agreed to the day it
// is invoiced, which is not the order the navigation lists the pages in.
export const lifecycle: FeatureSlug[] = ["customers", "resources", "planning", "execution", "resolution", "billing"]

export function featureBySlug(slug: string): Feature | undefined {
  return features.find((feature) => feature.slug === slug)
}
