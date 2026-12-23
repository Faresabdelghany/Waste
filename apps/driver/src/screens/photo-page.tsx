// A photo of a stop (O1 of #290, ADR-0014): the app's own camera, dark
// whatever the phone's theme, then the picture before it goes. The bytes are
// the Command Queue's from there until Storage has them. A page over the
// camera's would be a second window for one picture, so the two are one page.
import { useEffect, useRef, useState } from "react"
import { Image, Linking, Modal, Pressable, StyleSheet, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { StatusBar } from "expo-status-bar"
import { Camera as PhoneCamera, CameraView } from "expo-camera"
import { ArrowCounterClockwise, Camera, Check, Flashlight, Trash, X } from "phosphor-react-native"

import type { ProofBytes } from "@waste/driver-app/commands"

import { dataUrlOf } from "../device/base64"
import { CAMERA_FAILED, type TakenPhoto } from "../device/photo"
import { proofOf } from "../device/photo-tools"
import { ActionBar, Button, Empty, Notice, Page, RoundButton, Txt } from "../ui/kit"
import { radius, space, TOUCH, useTheme } from "../ui/theme"

export type PhotoPageProps = { title: string; sub: string; /** What the photo is taken for: sent from here, or kept for the form it was opened from. */ confirm: "Send photo" | "Use photo"; onPhoto: (photo: ProofBytes) => void; onClose: () => void }

export function PhotoPage({ title, sub, confirm, onPhoto, onClose }: PhotoPageProps) {
  const [taken, setTaken] = useState<TakenPhoto | null>(null)
  const [proof, setProof] = useState<ProofBytes | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const latest = useRef<TakenPhoto | null>(null)
  const shown = (picture: TakenPhoto | null) => {
    latest.current = picture
    setTaken(picture)
    setProof(null)
    setProblem(null)
    if (picture === null) return
    // Drawn to fit while the driver looks at it. One taken again meanwhile is the one that counts.
    proofOf(picture).then(
      (bytes) => {
        if (latest.current === picture) setProof(bytes)
      },
      (error: unknown) => {
        if (latest.current === picture) setProblem(error instanceof Error ? error.message : CAMERA_FAILED)
      },
    )
  }
  if (taken === null) return <CameraPage onTaken={shown} onClose={onClose} />
  return (
    <Page
      title={title}
      sub={sub}
      fixed
      onClose={onClose}
      foot={
        <ActionBar>
          <Button label="Take again" icon={ArrowCounterClockwise} size="bar" onPress={() => shown(null)} />
          <Button
            label={confirm}
            variant="main"
            size="bar"
            grow
            busy={proof === null && problem === null}
            disabled={problem !== null}
            onPress={() => {
              if (proof !== null) onPhoto(proof)
            }}
          />
        </ActionBar>
      }
    >
      <Picture uri={taken.uri} label={title} />
      {problem === null ? null : <Notice title={problem} />}
    </Page>
  )
}

const Picture = ({ uri, label }: { uri: string; label: string }) => <Image accessible accessibilityRole="image" accessibilityLabel={label} source={{ uri }} resizeMode="cover" style={styles.picture} />

/** The camera's own colours, by day and by night. */
const DARK = "#17181b"
const WHITE = "#ffffff"

function CameraPage({ onTaken, onClose }: { onTaken: (picture: TakenPhoto) => void; onClose: () => void }) {
  const theme = useTheme()
  const camera = useRef<CameraView>(null)
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [failed, setFailed] = useState(false)
  const [light, setLight] = useState(false)
  const [taking, setTaking] = useState(false)
  useEffect(() => {
    let current = true
    void PhoneCamera.getCameraPermissionsAsync()
      .then((held) => (held.granted || !held.canAskAgain ? held : PhoneCamera.requestCameraPermissionsAsync()))
      .then(
        (held) => current && setAllowed(held.granted),
        () => current && setAllowed(false),
      )
    return () => {
      current = false
    }
  }, [])
  const take = async () => {
    if (taking || camera.current === null) return
    setTaking(true)
    try {
      // The camera's own quality is left high: the photo is encoded once, to fit.
      const { uri, width, height } = await camera.current.takePictureAsync({ quality: 1, exif: false })
      onTaken({ uri, width, height })
    } catch {
      // The camera's own failure is a module's message, not a sentence for a driver.
      setFailed(true)
      setTaking(false)
    }
  }
  if (allowed === false)
    return (
      <Page
        title="Photo"
        onClose={onClose}
        foot={
          <ActionBar>
            <Button label="Not now" size="bar" onPress={onClose} />
            <Button label="Open settings" variant="main" size="bar" grow onPress={() => void Linking.openSettings().catch(() => undefined)} />
          </ActionBar>
        }
      >
        <Empty icon={Camera} title="The camera is off">
          <Txt tone="soft">Allow the camera for this app in the phone’s settings to take a photo.</Txt>
        </Empty>
      </Page>
    )
  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <StatusBar style="light" />
      <SafeAreaView accessibilityViewIsModal accessibilityLabel="Photo" style={styles.camera}>
        <View style={styles.cameraTop}>
          <RoundButton label="Close" icon={X} onPress={onClose} />
          <Txt variant="heading" color={WHITE}>
            Photo
          </Txt>
          <RoundButton label="Light" icon={Flashlight} selected={light} onPress={() => setLight(!light)} />
        </View>
        <View style={styles.between}>
          {/* The picture is as the finder shows it: both are three to four. */}
          <View style={styles.finder}>{allowed === true ? <CameraView ref={camera} style={StyleSheet.absoluteFill} facing="back" ratio="4:3" enableTorch={light} onMountError={() => setFailed(true)} /> : null}</View>
        </View>
        {failed ? <Notice title={CAMERA_FAILED} onDismiss={() => setFailed(false)} /> : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Take the photo"
          accessibilityState={{ disabled: taking || allowed !== true }}
          disabled={taking || allowed !== true}
          onPress={() => void take()}
          style={({ pressed }) => [styles.shutter, { backgroundColor: pressed || taking ? theme.accentPress : theme.accent }]}
        />
      </SafeAreaView>
    </Modal>
  )
}

/** The photo a form carries, or none yet: taken on its own page, and looked at again or taken off from there. */
export function PhotoField({ title, sub, photo, onPhoto }: { title: string; sub: string; photo: ProofBytes | null; onPhoto: (photo: ProofBytes | null) => void }) {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return (
    <View>
      <Button label={photo === null ? "Take photo" : "1 photo"} icon={photo === null ? Camera : Check} onPress={() => setOpen(true)} />
      {!open ? null : photo === null ? (
        <PhotoPage
          title={title}
          sub={sub}
          confirm="Use photo"
          onClose={close}
          onPhoto={(next) => {
            onPhoto(next)
            close()
          }}
        />
      ) : (
        <Page
          title={title}
          sub={sub}
          fixed
          onClose={close}
          foot={
            <ActionBar>
              <Button
                label="Remove photo"
                icon={Trash}
                size="bar"
                onPress={() => {
                  onPhoto(null)
                  close()
                }}
              />
              <Button label="Keep photo" variant="main" size="bar" grow onPress={close} />
            </ActionBar>
          }
        >
          <Picture uri={dataUrlOf(photo)} label={title} />
        </Page>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  picture: { flex: 1, width: "100%", borderRadius: radius.control },
  camera: { flex: 1, gap: space.md, backgroundColor: DARK },
  cameraTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: TOUCH, paddingHorizontal: space.md, paddingTop: space.sm },
  between: { flex: 1, justifyContent: "center", paddingHorizontal: space.xl },
  finder: { aspectRatio: 3 / 4, maxHeight: "100%", overflow: "hidden", borderRadius: radius.control },
  shutter: { alignSelf: "center", width: 84, height: 84, marginVertical: space.xl, borderRadius: radius.round, borderWidth: 6, borderColor: WHITE },
})
