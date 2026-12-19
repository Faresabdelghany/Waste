// The parts every screen is made of (ADR-0014), read as a screen reader and
// the screens' own tests read them: by role and by name.
import { fireEvent, render, screen } from "@testing-library/react-native"
import { useState } from "react"
import { ScrollView } from "react-native"
import { Warning } from "phosphor-react-native"

import { Badge, Button, CheckRow, Field, Notice, Screen, Select, Sheet, Txt, useScreenEnd } from "../kit"

describe("Button", () => {
  test("is a button by its label, and tells its press", async () => {
    const pressed = jest.fn()
    await render(<Button label="Start route" onPress={pressed} />)
    await fireEvent.press(screen.getByRole("button", { name: "Start route" }))
    expect(pressed).toHaveBeenCalledTimes(1)
  })

  test("takes no press while disabled or busy, and says so", async () => {
    const pressed = jest.fn()
    await render(
      <>
        <Button label="Send" onPress={pressed} disabled />
        <Button label="Save" onPress={pressed} busy />
      </>,
    )
    await fireEvent.press(screen.getByRole("button", { name: "Send" }))
    await fireEvent.press(screen.getByRole("button", { name: "Save" }))
    expect(pressed).not.toHaveBeenCalled()
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Save" })).toBeBusy()
  })

  test("drawn as its icon alone, keeps its label as its name", async () => {
    await render(<Button label="Dismiss" icon={Warning} iconOnly onPress={() => undefined} />)
    expect(screen.getByRole("button", { name: "Dismiss" })).toBeOnTheScreen()
    expect(screen.queryByText("Dismiss")).toBeNull()
  })
})

describe("Notice", () => {
  test("says its title and text, as an alert where something went wrong, and dismisses", async () => {
    const dismissed = jest.fn()
    await render(
      <Notice tone="destructive" role="alert" title="The server refused the waiting action" onDismiss={dismissed} actions={<Button label="Discard waiting actions" variant="outline" onPress={() => undefined} />}>
        The route is already completed
      </Notice>,
    )
    expect(screen.getByRole("alert")).toHaveTextContent("The server refused the waiting actionThe route is already completed")
    expect(screen.getByRole("button", { name: "Discard waiting actions" })).toBeOnTheScreen()
    expect(screen.getByText("The server refused the waiting action")).toBeOnTheScreen()
    expect(screen.getByText("The route is already completed")).toBeOnTheScreen()
    await fireEvent.press(screen.getByRole("button", { name: "Dismiss" }))
    expect(dismissed).toHaveBeenCalledTimes(1)
  })
})

describe("Sheet", () => {
  test("mounts nothing while closed, and shows its title, content and footer while open", async () => {
    const closed = jest.fn()
    const { rerender } = await render(
      <Sheet open={false} onClose={closed} title="End route?">
        <Txt>Every stop is done.</Txt>
      </Sheet>,
    )
    expect(screen.queryByText("End route?")).toBeNull()
    await rerender(
      <Sheet open onClose={closed} title="End route?" description="This cannot be undone." footer={<Button label="End route" onPress={() => undefined} />}>
        <Txt>Every stop is done.</Txt>
      </Sheet>,
    )
    expect(screen.getByRole("header", { name: "End route?" })).toBeOnTheScreen()
    expect(screen.getByText("This cannot be undone.")).toBeOnTheScreen()
    expect(screen.getByText("Every stop is done.")).toBeOnTheScreen()
    expect(screen.getByRole("button", { name: "End route" })).toBeOnTheScreen()
    await fireEvent.press(screen.getByRole("button", { name: "Close" }))
    expect(closed).toHaveBeenCalledTimes(1)
  })
})

describe("Field", () => {
  test("is found by its label, tells what is typed, and shows what is wrong with it", async () => {
    function Form() {
      const [value, setValue] = useState("")
      return <Field label="Weight (kg)" value={value} onChangeText={setValue} error={value === "x" ? "Whole kilograms" : null} />
    }
    await render(<Form />)
    await fireEvent.changeText(screen.getByLabelText("Weight (kg)"), "x")
    expect(screen.getByLabelText("Weight (kg)")).toHaveProp("value", "x")
    expect(screen.getByText("Whole kilograms")).toBeOnTheScreen()
  })
})

describe("Select", () => {
  test("reads its choice, and picks another from the sheet it opens", async () => {
    function Form() {
      const [value, setValue] = useState<"a" | "b" | null>(null)
      return (
        <Select
          label="Vehicle"
          value={value}
          onChange={setValue}
          placeholder="Choose a vehicle"
          options={[
            { value: "a", label: "KR-101", detail: "Rear loader" },
            { value: "b", label: "KR-202" },
          ]}
        />
      )
    }
    await render(<Form />)
    expect(screen.getByText("Choose a vehicle")).toBeOnTheScreen()
    expect(screen.queryByRole("radio", { name: "KR-202" })).toBeNull()
    await fireEvent.press(screen.getByRole("button", { name: "Vehicle" }))
    expect(screen.getByText("Rear loader")).toBeOnTheScreen()
    await fireEvent.press(screen.getByRole("radio", { name: "KR-202" }))
    expect(screen.queryByRole("radio", { name: "KR-202" })).toBeNull()
    expect(screen.getByRole("button", { name: "Vehicle" })).toHaveAccessibilityValue({ text: "KR-202" })
  })
})

describe("CheckRow and Badge", () => {
  test("a tick box is a checkbox by its label and flips; a badge says its label", async () => {
    function Form() {
      const [checked, setChecked] = useState(false)
      return (
        <>
          <CheckRow label="The container is damaged" checked={checked} onChange={setChecked} />
          <Badge label="Active" tone="success" />
        </>
      )
    }
    await render(<Form />)
    const box = screen.getByRole("checkbox", { name: "The container is damaged" })
    expect(box).not.toBeChecked()
    await fireEvent.press(box)
    expect(screen.getByRole("checkbox", { name: "The container is damaged" })).toBeChecked()
    expect(screen.getByText("Active")).toBeOnTheScreen()
  })
})

describe("Screen", () => {
  function Composer() {
    const holdEnd = useScreenEnd()
    return <Field label="Message to the office" value="" onChangeText={() => undefined} onFocus={() => holdEnd(true)} onBlur={() => holdEnd(false)} />
  }
  const laidOut = (height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 400, height } } })

  test("brings its end back as the keyboard takes its room for the last field, and leaves the page alone as the room returns", async () => {
    const toEnd = jest.spyOn(ScrollView.prototype, "scrollToEnd").mockImplementation(() => undefined)
    await render(
      <Screen>
        <Composer />
      </Screen>,
    )
    // A layout told at the field is taken by the first part above it that listens for one: the screen's scroll.
    const field = screen.getByLabelText("Message to the office")
    await fireEvent(field, "layout", laidOut(800))
    await fireEvent(field, "focus")
    await fireEvent(field, "layout", laidOut(500))
    expect(toEnd).toHaveBeenCalledTimes(1)

    // The keyboard is put away and the field keeps the focus: the driver has scrolled on, and stays there.
    await fireEvent(field, "layout", laidOut(800))
    expect(toEnd).toHaveBeenCalledTimes(1)

    await fireEvent(field, "blur")
    await fireEvent(field, "layout", laidOut(500))
    expect(toEnd).toHaveBeenCalledTimes(1)
    toEnd.mockRestore()
  })
})
