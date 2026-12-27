// What a spec asks of the local stack itself, beside the browser and the API:
// the owner's scripts and Auth's admin API, neither of which the product's
// surfaces reach. Both are the stack's on this machine and nothing else's:
// the scripts are loopback-only, and the key is the one the CLI minted for
// this clone's stack, read from the CLI as CI's job reads it, never from the
// environment or a file.
import { execFileSync } from "node:child_process"
import path from "node:path"

import { E2E } from "./env"

const REPOSITORY = path.resolve(__dirname, "../../..")

/** Marks the suite's administrator a Platform Operator with the owner's script (ADR-0015), or takes the mark away with `"--withdraw"`. */
export const markOperator = (...withdraw: string[]) =>
  execFileSync("node", ["--env-file-if-exists=../../.env", "--import", "tsx", "scripts/grant-operator.ts", "--email", E2E.loginEmail, ...withdraw], {
    cwd: path.join(REPOSITORY, "packages/db"),
    stdio: "pipe",
  })

let stack: { url: string; serviceKey: string } | undefined

/** The stack's Auth address and its service-role key, as `supabase status` names them. */
function stackOf(): { url: string; serviceKey: string } {
  if (stack !== undefined) return stack
  const status = execFileSync(path.join(REPOSITORY, "node_modules/.bin/supabase"), ["status", "-o", "env"], { cwd: REPOSITORY, stdio: ["ignore", "pipe", "ignore"] }).toString()
  const value = (name: string): string => {
    const found = new RegExp(`^${name}="?([^"\n]+)"?$`, "m").exec(status)?.[1]
    if (found === undefined) throw new Error(`supabase status names no ${name}: is the stack started (pnpm stack:start)?`)
    return found
  }
  stack = { url: value("API_URL"), serviceKey: value("SERVICE_ROLE_KEY") }
  return stack
}

/** One call to Auth's admin API under the stack's key; throws on a refusal, naming the path and the status alone. */
async function authAdmin(pathname: string, body: unknown): Promise<Record<string, unknown>> {
  const { url, serviceKey } = stackOf()
  const answer = await fetch(`${url}/auth/v1${pathname}`, {
    method: "POST",
    headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  })
  if (!answer.ok) throw new Error(`Auth answered ${answer.status} to ${pathname}`)
  return (await answer.json()) as Record<string, unknown>
}

/** A confirmed Login with a password, as the Owner makes one by hand (supabase/README.md). */
export async function makeLogin(email: string, password: string): Promise<void> {
  await authAdmin("/admin/users", { email, password, email_confirm: true })
}

/**
 * The one-time token of a recovery link for a Login, as Auth would have
 * mailed it: the stack runs no mail server, so no mail carries one here.
 */
export async function recoveryTokenFor(email: string): Promise<string> {
  const made = await authAdmin("/admin/generate_link", { type: "recovery", email })
  if (typeof made.hashed_token !== "string") throw new Error("Auth made a recovery link without a token")
  return made.hashed_token
}
