// What the Driver App's start screen says of each route: when it is driven,
// and of the one underway how far it has come and where it goes next.
import type { DriverRouteDetail } from "@waste/contracts/driver-commands"
import type { Route } from "@waste/contracts/routes"
import { addDays } from "@waste/domain/days"
import { count } from "@waste/domain/text"

import { dayIn } from "@waste/client/clock"

import type { QueueEntry } from "./command-queue"
import { routeActions, routesInDayOrder, underway, withTaps } from "./route-view"
import { nextStep, routeSteps, savedLine, splitAddress, whenLine } from "./stop-view"

/** "Today at 06:00, 10 stops", the day told on the project's clock. */
export function startLine(route: Pick<Route, "operatingDate" | "plannedStartTime" | "progress">, now: Date, timeZone: string | undefined): string {
  const today = dayIn(now, timeZone)
  const day = route.operatingDate === today ? "Today" : route.operatingDate === addDays(today, 1) ? "Tomorrow" : whenLine(route.operatingDate, null)
  const time = route.plannedStartTime === null ? "" : ` at ${route.plannedStartTime.slice(0, 5)}`
  return `${day}${time}, ${count(route.progress.total, "stop")}`
}

/** The routes there is something to drive on, the one underway first. One ended is behind the driver, sent or not. */
export function routesToDrive(routes: readonly Route[], waiting: readonly QueueEntry[]): Route[] {
  const left = routesInDayOrder(routes).filter((route) => route.status !== "completed" && route.status !== "cancelled" && (!underway(route, waiting) || routeActions(route, null, waiting).end))
  return [...left.filter((route) => underway(route, waiting)), ...left.filter((route) => !underway(route, waiting))]
}

/** A first read that found no server, with nothing kept on the phone to show. */
export const unreachableLine = (waiting: number, messages = 0): string => `Your routes load as soon as there is a connection. ${waiting + messages === 0 ? "Nothing on this phone is waiting to be sent." : `${savedLine(waiting, messages)}.`}`

export const notADriverLine = (email: string | null): string => `${email ?? "This login"} is not an active driver’s login.`

/** Where the route underway goes next: a stop's street, or the station it unloads at; null once there is nothing left. */
export function nextPlace(read: DriverRouteDetail, waiting: readonly QueueEntry[], stationName: (id: string) => string): string | null {
  const step = nextStep(routeSteps(withTaps(read, waiting), waiting), new Set())
  if (step === null) return null
  return step.kind === "stop" ? splitAddress(step.stop.address).street : stationName(step.unloadingStationId)
}

/** What the driver is asked where the phone's settings keep the position from the app. It asks for no more than the app does: "while using the app". */
export const POSITION_OFF = "The office follows the route while you drive. Allow position while the app is in use, and it also works when the app is not on screen."
export const POSITION_ON = "The office sees your position until you end the route, also when the app is not on screen."
