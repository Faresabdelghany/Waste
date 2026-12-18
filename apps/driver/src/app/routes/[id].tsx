// A route's screen (ADR-0014): the web's `/driver/routes/[id]`
// (apps/web/components/waste/driver/driver-route-screen.tsx) — the frame, and
// the route the link named in it.
import { useLocalSearchParams } from "expo-router"

import { DriverFrame } from "../../screens/driver-frame"
import { DriverRouteScreen } from "../../screens/route-screen"

export default function RouteRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return (
    <DriverFrame>
      <DriverRouteScreen routeId={id} />
    </DriverFrame>
  )
}
