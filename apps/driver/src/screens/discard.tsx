// Giving up the actions the server refuses whole (ADR-0014), the only way a
// person empties the queue: what would never be sent is named before it goes.
// The start screen asks it over a dimmed screen, a route in its card.
import { Trash, X } from "phosphor-react-native"

import { count } from "@waste/domain/text"
import { actionLine, discardQuestion, routeSteps, splitAddress } from "@waste/driver-app/stop-view"
import { pickupIdOf } from "@waste/driver-app/commands"

import { useDriverApp, useDriverAppState } from "../providers/phone-provider"
import { ActionBar, Button, ListRow, Marker, Question, Rows, Txt } from "../ui/kit"

const NAMED = 3

export function DiscardRows() {
  const { waiting, routes, me } = useDriverAppState()
  return (
    <>
      <Rows label="Actions">
        {waiting.slice(0, NAMED).map((entry, index) => {
          const { routeId } = entry.command
          const read = routes[routeId]
          const pickupId = pickupIdOf(entry.command)
          const step = read?.status === "ready" ? routeSteps(read.detail, waiting).find((candidate) => candidate.key === pickupId) : undefined
          const stop = step?.kind === "stop" ? step : undefined
          const route = me?.routes.find((candidate) => candidate.id === routeId)
          return <ListRow key={entry.command.id} first={index === 0} lead={<Marker icon={X} fill="refused" />} title={stop === undefined ? (route?.label ?? "The route") : splitAddress(stop.stop.address).street} detail={actionLine(entry, stop?.number, me?.timezone)} />
        })}
      </Rows>
      {waiting.length > NAMED ? <Txt tone="soft">{`And ${count(waiting.length - NAMED, "more action")}`}</Txt> : null}
    </>
  )
}

export function DiscardBar({ onClose }: { onClose: () => void }) {
  const app = useDriverApp()
  return (
    <ActionBar>
      <Button
        label="Discard"
        icon={Trash}
        variant="danger"
        size="bar"
        onPress={() => {
          onClose()
          void app.discardWaiting()
        }}
      />
      <Button label="Keep it" variant="main" size="bar" grow onPress={onClose} />
    </ActionBar>
  )
}

export function DiscardQuestion({ onClose }: { onClose: () => void }) {
  const { waiting } = useDriverAppState()
  return (
    <Question {...discardQuestion(waiting.length)} onClose={onClose} foot={<DiscardBar onClose={onClose} />}>
      <DiscardRows />
    </Question>
  )
}
