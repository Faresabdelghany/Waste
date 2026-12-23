// The component tests (`*.test.tsx`) run under jest-expo, which stands in for
// the phone; the pure rules beside them (`*.test.ts`) run on node:test as the
// rest of the workspace's do (package.json's `test`). pnpm keeps a package's
// files under node_modules/.pnpm/<name>@<version>/node_modules/<name>, so the
// packages Babel must still compile are named behind that prefix too.
const compiled = [
  "(jest-)?react-native",
  "@react-native(-community)?",
  "expo(nent)?",
  "@expo(nent)?/.*",
  "@expo-google-fonts/.*",
  "react-navigation",
  "@react-navigation/.*",
  "react-native-svg",
  "phosphor-react-native",
  "@maplibre/.*",
  "@waste/.*",
].join("|")

/** @type {import('jest').Config} */
module.exports = {
  preset: "jest-expo",
  testMatch: ["<rootDir>/src/**/__tests__/*.test.tsx"],
  setupFilesAfterEnv: ["<rootDir>/src/testing/jest-setup.ts"],
  transformIgnorePatterns: [`node_modules/(?!(?:\\.pnpm/[^/]+/node_modules/)?(?:${compiled}))`],
  moduleNameMapper: { "^@/(.*)$": "<rootDir>/src/$1" },
  // A file's first test pays for compiling the screen and everything under it, which a cold CI runner does not do inside jest's five seconds.
  testTimeout: 30_000,
}
