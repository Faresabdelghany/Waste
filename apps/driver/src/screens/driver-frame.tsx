// The Driver App's frame (#145, ADR-0014): what stands around the start
// screen, and in front of both screens until there is a day to show. The header names the app and the driver and offers
// Change password and Sign out. A login the door does not take shows the
// door's sentence; a first read that found no server, with nothing kept on
// the phone, shows only the count of what waits and Retry. Once the start
// screen has been read the last read stays on screen, and the banner says
// when the server is out of reach or a batch was refused whole — the second
// beside Discard waiting actions, the only way a person empties the queue.
import { useState, type ReactNode } from "react"
import { ArrowClockwise, CheckCircle, CloudSlash, Key, SignOut, Truck, Warning } from "phosphor-react-native"

import { unreachableBanner } from "@waste/driver-app/route-view"

import { useDriverApp, useDriverAppState, useSession } from "../providers/phone-provider"
import { Button, Notice, Row, Screen, Sheet, Stack, Txt } from "../ui/kit"
import { useTheme } from "../ui/theme"
import { ChangePasswordSheet } from "./change-password-sheet"

export function DriverFrame({ children }: { children: ReactNode }) {
  const theme = useTheme()
  const session = useSession()
  const state = useDriverAppState()
  const [changingPassword, setChangingPassword] = useState(false)
  const [passwordChanged, setPasswordChanged] = useState(false)
  const [leaving, setLeaving] = useState(false)

  return (
    <Screen>
      <Row justify="space-between" wrap={false}>
        <Row gap={8} wrap={false} style={{ flexShrink: 1 }}>
          <Truck size={26} color={theme.accentText} weight="duotone" />
          <Stack gap={0} style={{ flexShrink: 1 }}>
            <Txt variant="label" weight="600">
              Driver App
            </Txt>
            {state.me === null ? null : (
              <Txt variant="small" muted numberOfLines={1}>
                {state.me.driver.name}
              </Txt>
            )}
          </Stack>
        </Row>
        <Row gap={4} wrap={false}>
          <Button label="Change password" icon={Key} iconOnly variant="ghost" onPress={() => setChangingPassword(true)} />
          <Button
            label="Sign out"
            icon={SignOut}
            iconOnly
            variant="ghost"
            busy={leaving}
            onPress={() => {
              setLeaving(true)
              void session.signOutOfPhone().finally(() => setLeaving(false))
            }}
          />
        </Row>
      </Row>
      <ChangePasswordSheet open={changingPassword} onClose={() => setChangingPassword(false)} onChanged={() => setPasswordChanged(true)} />
      {passwordChanged ? (
        <Notice tone="success" icon={CheckCircle} onDismiss={() => setPasswordChanged(false)}>
          Password changed
        </Notice>
      ) : null}
      <SignedIn>{children}</SignedIn>
    </Screen>
  )
}

function SignedIn({ children }: { children: ReactNode }) {
  const state = useDriverAppState()
  if (state.status === "not-a-driver") {
    return (
      <Notice tone="destructive" role="alert" icon={Warning} title="This login does not drive">
        {state.refusal ?? ""}
      </Notice>
    )
  }
  if (state.status === "unreachable") return <UnreachableScreen />
  if (state.status === "loading") {
    return (
      <Txt muted center style={{ paddingVertical: 32 }}>
        Loading your routes…
      </Txt>
    )
  }
  return (
    <>
      <DriverBanner />
      {children}
    </>
  )
}

/** After a load with no server: the count and Retry, and nothing stale. */
function UnreachableScreen() {
  const theme = useTheme()
  const app = useDriverApp()
  const state = useDriverAppState()
  const [retrying, setRetrying] = useState(false)
  return (
    <Stack style={{ alignItems: "center", borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: 24 }}>
      <CloudSlash size={32} color={theme.mutedForeground} />
      <Notice role="status">{unreachableBanner(state.waiting.length)}</Notice>
      <Button
        label="Retry"
        icon={ArrowClockwise}
        busy={retrying}
        onPress={() => {
          setRetrying(true)
          void app.retry().finally(() => setRetrying(false))
        }}
      />
    </Stack>
  )
}

function DriverBanner() {
  const app = useDriverApp()
  const state = useDriverAppState()
  const [confirming, setConfirming] = useState(false)
  const count = state.waiting.length
  return (
    <>
      {state.unreachable ? (
        <Notice role="status" icon={CloudSlash} title={unreachableBanner(count)} actions={<Button label="Retry" icon={ArrowClockwise} variant="outline" onPress={() => void app.retry()} />}>
          Your actions are kept on this phone and sent when the connection returns.
        </Notice>
      ) : null}
      {state.refused === null ? null : (
        <Notice tone="destructive" role="alert" icon={Warning} title={`The server refused ${count === 1 ? "the waiting action" : `the ${count} waiting actions`}`} actions={<Button label="Discard waiting actions" variant="outline" onPress={() => setConfirming(true)} />}>
          {state.refused}
        </Notice>
      )}
      <DiscardDialog open={confirming} onOpenChange={setConfirming} />
    </>
  )
}

/** Empties the queue of what the server refuses whole, behind a confirm: the only way a person does. */
export function DiscardDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const app = useDriverApp()
  const count = useDriverAppState().waiting.length
  return (
    <Sheet
      open={open}
      onClose={() => onOpenChange(false)}
      title={count === 1 ? "Discard this action?" : `Discard ${count} actions?`}
      description={`${count === 1 ? "It" : "They"} will never be sent. This cannot be undone.`}
      footer={
        <>
          <Button label="Keep" variant="outline" onPress={() => onOpenChange(false)} />
          <Button
            label="Discard"
            variant="destructive"
            onPress={() => {
              onOpenChange(false)
              void app.discardWaiting()
            }}
          />
        </>
      }
    />
  )
}
