// What every component test starts from: the phone's safe area stood in for,
// as react-native-safe-area-context ships it for tests, and a network that
// tells of no change (a test wakes the wiring itself where it means to).
import mockSafeAreaContext from "react-native-safe-area-context/jest/mock"

jest.mock("react-native-safe-area-context", () => mockSafeAreaContext)
jest.mock("expo-network", () => ({ addNetworkStateListener: () => ({ remove: () => undefined }) }))
