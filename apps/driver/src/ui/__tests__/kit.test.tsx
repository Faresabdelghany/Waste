// The parts every screen is made of (ADR-0014), read as a screen reader and
// the screens' own tests read them: by role and by name.
import { fireEvent, render, screen } from "@testing-library/react-native"
import { useState } from "react"
import { Warning } from "phosphor-react-native"

import { CheckRow, Choices, Keypad, TextField } from "../form"
import { Button, Notice, Page, RoundButton, SyncBar, Txt } from "../kit"

describe("Button", () => {
  test("is a button by its label, and tells its press", async () => {
    const pressed = jest.fn()
    await render(<Button label="Start route" onPress={pressed} />)
    await fireEvent.press(screen.getByRole("button", { name: "Start route" }))
    expect(pressed).toHaveBeenCalledTimes(1)
  })

  test("takes no press while disabled, busy or asleep, and says so", async () => {
    const pressed = jest.fn()
    await render(
      <>
        <Button label="Send" onPress={pressed} disabled />
        <Button label="Save" onPress={pressed} busy />
        <Button label="Complete" onPress={pressed} asleep />
      </>,
    )
    for (const name of ["Send", "Save", "Complete"]) {
      await fireEvent.press(screen.getByRole("button", { name }))
      expect(screen.getByRole("button", { name })).toBeDisabled()
    }
    expect(pressed).not.toHaveBeenCalled()
    expect(screen.getByRole("button", { name: "Save" })).toBeBusy()
  })

  test("drawn as its icon alone, keeps its label as its name", async () => {
    await render(<RoundButton label="Route options" icon={Warning} onPress={() => undefined} />)
    expect(screen.getByRole("button", { name: "Route options" })).toBeOnTheScreen()
    expect(screen.queryByText("Route options")).toBeNull()
  })
})

test("a Notice is an alert of its title and text, and dismisses", async () => {
  const dismissed = jest.fn()
  await render(
    <Notice title="“Complete” not accepted" onDismiss={dismissed}>
      The route is already completed
    </Notice>,
  )
  expect(screen.getByRole("alert")).toHaveTextContent("“Complete” not acceptedThe route is already completed")
  await fireEvent.press(screen.getByRole("button", { name: "Dismiss" }))
  expect(dismissed).toHaveBeenCalledTimes(1)
})

test("a SyncBar is an alert only for a refusal, and its action is pressed", async () => {
  const pressed = jest.fn()
  const { rerender } = await render(<SyncBar state="refused" title="Stop 4 was not accepted" action={{ label: "See it", onPress: pressed }} />)
  expect(screen.getByRole("alert")).toHaveTextContent("Stop 4 was not accepted")
  await fireEvent.press(screen.getByRole("button", { name: "See it" }))
  expect(pressed).toHaveBeenCalledTimes(1)
  await rerender(<SyncBar state="offline" title="No connection" />)
  expect(screen.queryByRole("alert")).toBeNull()
  expect(screen.getByText("No connection")).toBeOnTheScreen()
})

test("a Page stands under its title, with its foot, and closes", async () => {
  const closed = jest.fn()
  await render(
    <Page title="Note" sub="Stop 2" onClose={closed} foot={<Button label="Save note" onPress={() => undefined} />}>
      <Txt>The words</Txt>
    </Page>,
  )
  expect(screen.getByRole("header", { name: "Note" })).toBeOnTheScreen()
  expect(screen.getByText("Stop 2")).toBeOnTheScreen()
  expect(screen.getByRole("button", { name: "Save note" })).toBeOnTheScreen()
  await fireEvent.press(screen.getByRole("button", { name: "Close" }))
  expect(closed).toHaveBeenCalledTimes(1)
})

describe("the form", () => {
  test("a field is found by its label, tells what is typed, and shows what is wrong with it", async () => {
    function Form() {
      const [value, setValue] = useState("")
      return <TextField label="Ticket" optional value={value} onChangeText={setValue} error={value === "x" ? "Too short" : null} />
    }
    await render(<Form />)
    await fireEvent.changeText(screen.getByLabelText("Ticket (optional)"), "x")
    expect(screen.getByLabelText("Ticket (optional)")).toHaveProp("value", "x")
    expect(screen.getByRole("alert")).toHaveTextContent("Too short")
  })

  test("a password is hidden until its eye is pressed", async () => {
    await render(<TextField label="Password" secret value="secret" onChangeText={() => undefined} />)
    expect(screen.getByLabelText("Password")).toHaveProp("secureTextEntry", true)
    await fireEvent.press(screen.getByRole("button", { name: "Show password" }))
    expect(screen.getByLabelText("Password")).toHaveProp("secureTextEntry", false)
    expect(screen.getByRole("button", { name: "Hide password" })).toBeOnTheScreen()
  })

  test("a choice picks one of a few, none beforehand; a tick box flips", async () => {
    function Form() {
      const [value, setValue] = useState<"a" | "b" | null>(null)
      const [checked, setChecked] = useState(false)
      return (
        <>
          <Choices
            label="Reason"
            options={[
              { value: "a", label: "Inaccessible" },
              { value: "b", label: "Safety" },
            ]}
            value={value}
            onChange={setValue}
          />
          <CheckRow label="Refused" checked={checked} onChange={setChecked} />
        </>
      )
    }
    await render(<Form />)
    for (const option of screen.getAllByRole("radio")) expect(option).not.toBeChecked()
    await fireEvent.press(screen.getByRole("radio", { name: "Safety" }))
    expect(screen.getByRole("radio", { name: "Safety" })).toBeChecked()
    await fireEvent.press(screen.getByRole("checkbox", { name: "Refused" }))
    expect(screen.getByRole("checkbox", { name: "Refused" })).toBeChecked()
  })

  test("the pad types a number with no zero in front and no more digits than fit, the comma among its keys", async () => {
    function Form() {
      const [value, setValue] = useState("")
      return <Keypad value={value} unit="kg" digits={3} onChange={setValue} />
    }
    await render(<Form />)
    for (const key of ["0", "1", "2", "3", "4"]) await fireEvent.press(screen.getByRole("button", { name: key }))
    expect(screen.getByLabelText("123 kg")).toBeOnTheScreen()
    await fireEvent.press(screen.getByRole("button", { name: "Delete last digit" }))
    for (const name of ["Comma", "5"]) await fireEvent.press(screen.getByRole("button", { name }))
    expect(screen.getByLabelText("12,5 kg")).toBeOnTheScreen()
  })
})
