// The Driver App's start screen (#145, ADR-0014), as the web's is
// (apps/web/components/waste/driver/driver-start-screen.tsx), from
// `GET /driver/me`: the open Session, and the routes the door bounds — ready
// or active, or completed today — by operating date, with no date picker. A
// ready route offers Start on its planned vehicle and trailer, changeable from
// the project's lists the door carries (#144). Whether the driver may take
// that vehicle, whether it is in service and whether another route is still
// open are the server's to say: the start is sent, and a refusal comes back
// as its sentence on the route, which stays ready. The web's install hint has
// no place here: a native app is installed already.
import { useState } from "react"
import { router } from "expo-router"
import { ArrowClockwise, Play } from "phosphor-react-native"

import type { DriverMe } from "@waste/contracts/driver-commands"
import type { Route } from "@waste/contracts/routes"
import { formatShortDay } from "@waste/domain/days"
import { routeActions, routesInDayOrder, waitingOn } from "@waste/driver-app/route-view"
import { ROUTE_STATUS_LABELS } from "@waste/driver-app/words/route-labels"

import { useDriverApp, useDriverAppState } from "../providers/phone-provider"
import { Badge, Button, Card, Divider, Row, Select, Stack, Txt, type Option } from "../ui/kit"
import { space } from "../ui/theme"
import { KeptNotice, progressLine, RejectionList } from "./driver-parts"

/** Opens a route's screen: the web's `DriverLink` to `/driver/routes/:id`. */
const openRoute = (id: string) => router.push({ pathname: "/routes/[id]", params: { id } })

/** The start screen's content, under `DriverFrame`: nothing until the door's start screen has been read. */
export function StartScreen() {
  const app = useDriverApp()
  const state = useDriverAppState()
  const me = state.me
  if (me === null) return null
  const open = me.openSession === null ? undefined : me.routes.find((candidate) => candidate.id === me.openSession?.routeId)

  return (
    <Stack gap={space.lg}>
      <KeptNotice readAt={state.shownFrom.me} timeZone={me.timezone} />
      {open === undefined ? null : (
        <Card tone="info">
          <Row justify="space-between" wrap={false}>
            <Stack gap={0} style={{ flexShrink: 1 }}>
              <Txt variant="small" muted>
                You are on
              </Txt>
              <Txt variant="heading">{open.label}</Txt>
            </Stack>
            <Button label="Continue route" onPress={() => openRoute(open.id)} />
          </Row>
        </Card>
      )}
      <Row justify="space-between" wrap={false}>
        <Txt variant="heading" header>
          Your routes
        </Txt>
        <Button label="Refresh" icon={ArrowClockwise} variant="ghost" onPress={() => void app.retry()} />
      </Row>
      {me.routes.length === 0 ? (
        <Card>
          <Txt variant="small" muted>
            No route is dispatched to you. When the office dispatches one, it appears here.
          </Txt>
        </Card>
      ) : (
        <Stack>
          {routesInDayOrder(me.routes).map((candidate) => (
            <RouteCard key={candidate.id} route={candidate} me={me} />
          ))}
        </Stack>
      )}
    </Stack>
  )
}

function RouteCard({ route, me }: { route: Route; me: DriverMe }) {
  const app = useDriverApp()
  const state = useDriverAppState()
  const waiting = waitingOn(state.waiting, route.id)
  const actions = routeActions(route, null, state.waiting)
  const rejections = state.rejections.filter((rejection) => rejection.routeId === route.id && rejection.pickupId === null)

  return (
    <Card accessibilityLabel={`Route ${route.label}`}>
      <Row justify="space-between" align="flex-start" wrap={false}>
        <Stack gap={2} style={{ flexShrink: 1 }}>
          <Txt variant="heading" header>
            {route.label}
          </Txt>
          <Txt variant="small" muted>
            {`${formatShortDay(route.operatingDate)}${route.plannedStartTime === null ? "" : ` · starts ${route.plannedStartTime.slice(0, 5)}`}`}
          </Txt>
          <Txt variant="small" muted>
            {progressLine(route.progress)}
          </Txt>
        </Stack>
        <Stack gap={space.xs} style={{ alignItems: "flex-end" }}>
          <Badge label={ROUTE_STATUS_LABELS[route.status]} tone={route.status === "active" ? "info" : "neutral"} />
          {waiting.length > 0 ? <Badge label="Sending" /> : null}
        </Stack>
      </Row>
      <RejectionList rejections={rejections} onDismiss={app.dismiss} />
      {actions.start ? <StartForm route={route} me={me} /> : null}
      <Button label="Open route" variant={route.status === "active" ? "primary" : "outline"} onPress={() => openRoute(route.id)} />
    </Card>
  )
}

function StartForm({ route, me }: { route: Route; me: DriverMe }) {
  const app = useDriverApp()
  const vehicles = me.vehicles.filter((vehicle) => vehicle.kind !== "trailer")
  const trailers = me.vehicles.filter((vehicle) => vehicle.kind === "trailer")
  const planned = (id: string | null, from: typeof vehicles) => (id !== null && from.some((vehicle) => vehicle.id === id) ? id : "")
  const [vehicleId, setVehicleId] = useState(() => planned(route.planned.vehicleId, vehicles) || (vehicles[0]?.id ?? ""))
  const [trailerId, setTrailerId] = useState(() => planned(route.planned.trailerId, trailers))
  const vehicleOptions: Option<string>[] = vehicles.map((vehicle) => ({ value: vehicle.id, label: `${vehicle.label}${vehicle.id === route.planned.vehicleId ? " (planned)" : ""}` }))
  const trailerOptions: Option<string>[] = [{ value: "", label: "No trailer" }, ...trailers.map((trailer) => ({ value: trailer.id, label: `${trailer.label}${trailer.id === route.planned.trailerId ? " (planned)" : ""}` }))]

  const start = () => {
    if (vehicleId === "") return
    void app.tap({ kind: "start-route", routeId: route.id, body: { vehicleId, ...(trailerId === "" ? {} : { trailerId }) } })
  }

  return (
    <>
      <Divider />
      <Select label="Vehicle" value={vehicleId === "" ? null : vehicleId} options={vehicleOptions} onChange={setVehicleId} />
      {trailers.length > 0 ? <Select label="Trailer" value={trailerId} options={trailerOptions} onChange={setTrailerId} /> : null}
      <Button label="Start route" icon={Play} disabled={vehicleId === ""} onPress={start} />
    </>
  )
}
