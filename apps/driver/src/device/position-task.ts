// The task the system hands the phone's positions to while a route records
// (ADR-0014). A task is defined when the app's JavaScript starts, before any
// screen — expo-task-manager finds it by name when the system wakes the app
// — so this module is imported by the root layout for its effect, and
// defines nothing twice. What a delivery is made of is position-feed.ts's.
import { defineTask, isTaskDefined } from "expo-task-manager"

import { createPositionDeliveries } from "./position-feed"

export const POSITION_TASK = "waste-driver-positions"

const deliveries = createPositionDeliveries()

export const positionFeed = deliveries.feed

if (!isTaskDefined(POSITION_TASK)) {
  defineTask(POSITION_TASK, async ({ data, error }) => {
    deliveries.deliver(data, error)
  })
}
