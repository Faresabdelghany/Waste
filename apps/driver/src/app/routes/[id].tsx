// A route's screen (ADR-0014): the route the link named, on a screen of its own
// without the start screen's frame.
import { useLocalSearchParams } from "expo-router"

import { DriverRouteScreen } from "../../screens/route-screen"

export default function RouteRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <DriverRouteScreen routeId={id} />
}
