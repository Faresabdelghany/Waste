// `pnpm db:grant-operator -- --email <address> [--withdraw]`: marks a User
// Account a Platform Operator (ADR-0015), who sees every Company and adds one
// in Settings › Company & projects, or takes the mark away. As the owner, on
// a loopback URL only: on the Pilot it is the `grant-operator` operation of
// pilot-database.yml.
import { parseArgs } from "node:util"

import { Refused } from "@waste/domain/refusal"

import { createDb } from "../src/client"
import { setPlatformOperator, spellOperatorChange } from "../src/commands/platform-operators"
import { isLocalHost } from "../src/local-host"

const args = process.argv.slice(2)
if (args[0] === "--") args.shift()
const { values } = parseArgs({ args, options: { email: { type: "string" }, withdraw: { type: "boolean", default: false } }, strict: true })

const url = process.env.DATABASE_ADMIN_URL
if (!values.email?.trim()) {
  console.error("@waste/db: grant-operator needs --email")
  process.exit(1)
}
if (!url) {
  console.error("DATABASE_ADMIN_URL is not set (see .env.example at the repository root)")
  process.exit(1)
}
if (!isLocalHost(url)) {
  console.error(`@waste/db: grant-operator refuses ${new URL(url).hostname}: on the Pilot, run the grant-operator operation of pilot-database.yml`)
  process.exit(1)
}

const owner = createDb(url, { max: 1 })
try {
  console.log(`@waste/db: ${spellOperatorChange(await setPlatformOperator(owner.db, values.email, !values.withdraw), !values.withdraw)}`)
} catch (error) {
  if (!(error instanceof Refused)) throw error
  console.error(`@waste/db: grant-operator refused: ${error.message}`)
  process.exitCode = 1
} finally {
  await owner.close()
}
