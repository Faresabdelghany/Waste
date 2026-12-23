// What every component test starts from: the phone's safe area stood in for,
// as react-native-safe-area-context ships it for tests, a network that tells
// of no change (a test wakes the wiring itself where it means to), and the
// native views a test has none of — the map, which draws its pins as plain
// views, the camera, which takes one picture, and the buzzer.
import mockSafeAreaContext from "react-native-safe-area-context/jest/mock"

jest.mock("react-native-safe-area-context", () => mockSafeAreaContext)
jest.mock("expo-network", () => ({ addNetworkStateListener: () => ({ remove: () => undefined }) }))
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(async () => undefined), ImpactFeedbackStyle: { Heavy: "heavy" } }))
jest.mock("@maplibre/maplibre-react-native", () => {
  const { View } = jest.requireActual<typeof import("react-native")>("react-native")
  const nothing = () => null
  return { Map: View, Marker: View, Camera: nothing, GeoJSONSource: nothing, Layer: nothing }
})
jest.mock("expo-camera", () => {
  const { useImperativeHandle } = jest.requireActual<typeof import("react")>("react")
  const granted = { granted: true, canAskAgain: true }
  return {
    CameraView: ({ ref }: { ref: import("react").Ref<unknown> }) => {
      useImperativeHandle(ref, () => ({ takePictureAsync: async () => ({ uri: "file:///taken.jpg", width: 1200, height: 900 }) }))
      return null
    },
    Camera: { getCameraPermissionsAsync: jest.fn(async () => granted), requestCameraPermissionsAsync: jest.fn(async () => granted) },
  }
})
