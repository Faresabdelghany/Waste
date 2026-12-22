// The start screen's route (ADR-0014): the web's `/driver` — the frame, and
// the open Session and the driver's routes in it.
import { DriverFrame } from "../screens/driver-frame"
import { StartScreen } from "../screens/start-screen"

export default function StartRoute() {
  return (
    <DriverFrame>
      <StartScreen />
    </DriverFrame>
  )
}
