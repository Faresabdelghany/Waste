// drizzle-orm names expo-sqlite as an optional peer, and pnpm fills an optional
// peer from anywhere in the workspace: with the Driver App installed, the API's
// and the worker's drizzle-orm took expo-sqlite, and through it a second copy
// of expo and react-native — which a native build refuses (expo-doctor) and no
// server image wants. The servers reach Postgres alone, and the Driver App
// holds its SQLite without drizzle, so the peer is taken off the manifest.
// Neither an override nor a package extension removes a peer.
//
// The lockfile carries this file's checksum: the Pilot's Dockerfile copies it
// beside the lockfile, or its frozen install fails.
function readPackage(pkg) {
  if (pkg.name === "drizzle-orm") {
    delete pkg.peerDependencies?.["expo-sqlite"]
    delete pkg.peerDependenciesMeta?.["expo-sqlite"]
  }
  return pkg
}

module.exports = { hooks: { readPackage } }
