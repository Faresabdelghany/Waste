// The map's screen (ADR-0014): the card never grows past what is over it, so
// that its foot, where Complete stands, is always whole.
import { fireEvent, render, screen } from "@testing-library/react-native"
import { Dimensions, StyleSheet, type ViewStyle } from "react-native"

import { MapScreen } from "../drive"
import { Button, SyncBar, Txt } from "../kit"

test("the card gives way to what floats over it, and leaves a strip of the map", async () => {
  await render(
    <MapScreen map={null} top={<Txt>RC-1042</Txt>} float={<SyncBar state="message" title="Office" />} acts={{ aside: null, others: <Button label="All stops" onPress={() => undefined} /> }} bar={<Button label="Complete" onPress={() => undefined} />} cardKey="stop" onCovered={() => undefined}>
      <Txt>A long note</Txt>
    </MapScreen>,
  )
  const most = () => Number((StyleSheet.flatten(screen.getByTestId("card").props.style) as ViewStyle).maxHeight)
  const { height } = Dimensions.get("window")
  const laidOut = async (points: number) => {
    await fireEvent(screen.getByTestId("over-card"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: points } } })
    return most()
  }
  const alone = await laidOut(104)
  expect(alone).toBeLessThan(height - 104 - 68)
  expect(await laidOut(204)).toBe(alone - 100)
})
