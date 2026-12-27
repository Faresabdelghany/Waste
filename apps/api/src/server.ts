// The process entry: read the environment, open the database pools, build the
// verifier, bind the app, stop on the signals a host sends. Everything with
// behaviour lives in the modules this file composes, and is tested there.
//
// Two pools on the one connection string, both as the API role: the probe
// pool /readyz uses (@waste/db/probe says why a probe gets its own) and the
// request pool every authenticated request runs a
// transaction on (auth/principal.ts), sized by DATABASE_POOL_MAX where the
// environment sets it (#149) and postgres.js's 10 otherwise. Opening them connects to nothing:
// postgres.js dials on the first query, so the process starts whether or not
// the database is up, and /readyz says which (a database that is down at boot
// is the same as one that goes down later, and both are the balancer's to
// route around). The verifier holds the project's remote key set: jose
// fetches it on the first token, caches it, and refetches when a token names
// a key it has not seen, so key rotation needs no restart. The build /healthz
// names is the image's own file, read once here (build-info.ts): an image
// whose file says nothing usable stops before it binds.
import { getConnInfo } from "@hono/node-server/conninfo"
import { createDb, DEFAULT_POOL_MAX } from "@waste/db/client"
import { probePoolOptions } from "@waste/db/probe"
import { supabaseStorage } from "@waste/db/storage"
import { CHECK_TIMEOUT_MS } from "@waste/process/readiness"
import { providerFromEnv } from "@waste/routing/select"
import { listen } from "@waste/server/listen"
import type { Context } from "hono"
import { createRemoteJWKSet } from "jose"

import { createApp } from "./app"
import { addressRegisterFrom } from "./address-register/select"
import { createVerifier, supabaseAuth } from "./auth/verify"
import { readBuildInfo } from "./build-info"
import { previewEngine } from "./deps"
import { parseEnv } from "./env"
import { supabaseInviter } from "./login-invitations"
import { ensureProofBucket } from "./proof-bucket"

const env = parseEnv(process.env)
const build = readBuildInfo()
const probe = createDb(env.DATABASE_URL, probePoolOptions(CHECK_TIMEOUT_MS))
// An unset knob is `max: undefined`, which createDb reads as its default. The
// request pool prepares its statements (#707): a statement it has run before on
// a connection is one round trip instead of two, which every authenticated
// request pays several times over; env.ts holds DATABASE_URL to a session.
const pool = createDb(env.DATABASE_URL, { max: env.DATABASE_POOL_MAX, prepare: true })
const auth = supabaseAuth(env.SUPABASE_URL)
const verifier = createVerifier({ keySet: createRemoteJWKSet(auth.jwks), issuer: auth.issuer })
// The provider the preview calls (#173), with the key where it is OpenRouteService's; its name keys every Plan fingerprint too.
const routingEngine = previewEngine(providerFromEnv({ ROUTING_PROVIDER: env.ROUTING_PROVIDER, OPENROUTESERVICE_API_KEY: env.OPENROUTESERVICE_API_KEY }), env.ROUTING_PREVIEW_CALLS_PER_MINUTE)
// The public door's client where no trusted proxy names one: the socket's peer (auth/public-door.ts).
const peer = (c: Context): string | undefined => getConnInfo(c).remote.address

// The proofs' Storage (O1 of #290), where the deployment holds Supabase's service-role key; none, and the photo routes answer 503.
const storage = env.SUPABASE_SERVICE_ROLE_KEY === undefined ? null : supabaseStorage({ url: env.SUPABASE_URL, serviceKey: env.SUPABASE_SERVICE_ROLE_KEY })
if (storage !== null) void ensureProofBucket(storage, { info: (line) => console.log(`@waste/api: ${line}`), error: (line) => console.error(`@waste/api: ${line}`) })

// What invites a company's administrator by e-mail (ADR-0017), under the same key; none, and a company is added without a mail.
const invitations = env.SUPABASE_SERVICE_ROLE_KEY === undefined ? null : supabaseInviter({ url: env.SUPABASE_URL, serviceKey: env.SUPABASE_SERVICE_ROLE_KEY })

// The address register the lookup asks (#291 C13), with the owner's token where it is Dataforsyningen's; none unless ADDRESS_PROVIDER names one.
const addressRegister = addressRegisterFrom({ ADDRESS_PROVIDER: env.ADDRESS_PROVIDER, DATAFORSYNINGEN_TOKEN: env.DATAFORSYNINGEN_TOKEN, ADDRESS_REGISTER_URL: env.ADDRESS_REGISTER_URL })

const listening = await listen(
  createApp({
    probe,
    pool,
    verifier,
    databaseTimeoutMs: CHECK_TIMEOUT_MS,
    build,
    routingEngine,
    publicRequestsPerMinute: env.PUBLIC_REQUESTS_PER_MINUTE,
    apiKeyRequestsPerMinute: env.API_KEY_REQUESTS_PER_MINUTE,
    peer,
    trustedProxies: env.PUBLIC_TRUSTED_PROXIES ?? 0,
    storage,
    invitations,
    addressRegister,
  }),
  { host: env.HOST, port: env.PORT },
)
console.log(`@waste/api listening on ${listening.url}, verifying tokens from ${auth.issuer}, build ${build?.commit ?? "none"}, request pool max ${env.DATABASE_POOL_MAX ?? DEFAULT_POOL_MAX}, address register ${addressRegister?.name ?? "none"}`)

// Shutdown: the listener drains and the probe pool closes together, since a
// probe is not a request and 503 is the right answer to one that arrives
// mid-shutdown; so the two ceilings (the listener's grace, the pool's end
// timeout) overlap instead of adding up. The request pool closes after the
// listener, so a request in flight keeps the connection its transaction runs
// on until it has answered. Every close is idempotent, so a signal delivered
// twice (a terminal Ctrl-C plus tsx's relay of it, or SIGINT followed by
// SIGTERM) joins the one shutdown instead of killing the process mid-drain;
// hence `on`, not `once`. Every failure is printed, not only the last, and
// any failure exits 1.
const shutdown = async () => {
  const outcomes = await Promise.allSettled([listening.close(), probe.close()])
  outcomes.push(...(await Promise.allSettled([pool.close()])))
  const failures = outcomes.filter((outcome): outcome is PromiseRejectedResult => outcome.status === "rejected")
  for (const { reason } of failures) console.error(reason)
  process.exit(failures.length === 0 ? 0 : 1)
}
process.on("SIGINT", () => void shutdown())
process.on("SIGTERM", () => void shutdown())
