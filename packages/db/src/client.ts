// One connection pool, two faces: `db` is Drizzle over it for typed queries and
// transactions, `sql` is the postgres.js instance underneath for the statements
// Drizzle has no builder for (role and setting management, specimen tables in
// tests). Which role the pool logs in as is the URL's business: the API gets
// `wms_api`, migrations and bootstrap get the owner (see .env.example at the
// repository root).
//
// The two faces share one set of codecs, Drizzle's: Drizzle rewires the
// instance it is given so that dates, timestamps, intervals and JSON travel
// as Postgres text and it does the mapping itself. Through the raw face,
// therefore, `now()` arrives as a string and a Date parameter is not
// accepted; send temporal values as ISO strings there. Pinned by a test.
import { POOL_END_MS } from "@waste/process/shutdown"
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js"
import postgres, { type Sql } from "postgres"

import { CASING } from "./casing"
import * as schema from "./schema"

export type Db = PostgresJsDatabase<typeof schema>

/** A Drizzle transaction on the package's client, as `db.transaction` and `withCompany` (tenant.ts) hand it out. Nested, it is a savepoint. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0]

export type Database = {
  db: Db
  sql: Sql
  /** Ends the pool. Idempotent: a second call joins the first. */
  close(): Promise<void>
}

export type ClientOptions = {
  max?: number
  /** Where Postgres NOTICE messages go; dropped by default so `CREATE ... IF NOT EXISTS` stays quiet. */
  onnotice?: (notice: postgres.Notice) => void
  /**
   * A `search_path` for every connection of the pool, sent as a startup
   * parameter: it outranks the role's and the database's settings
   * (`pg_settings.source = client`), and Supabase's poolers forward it in
   * session mode. Unset, the connecting role's own setting applies.
   */
  searchPath?: string
  /**
   * How long one dial may take before it fails with `CONNECT_TIMEOUT`, in
   * seconds (postgres.js `connect_timeout`; its default is 30). A probe pool
   * sets it to the probe's bound, so a dial that hangs ends with the probe
   * instead of holding the connection for half a minute.
   */
  connectTimeoutSeconds?: number
  /**
   * A fixed delay between a failed connection and the pool's next dial, in
   * seconds (postgres.js `backoff`). Unset, postgres.js grows the delay with
   * every failure, up to 20 s, counted across the pool's connections; a probe
   * pool sets a small fixed one, so a database that comes back is seen within
   * that delay and not a backoff later.
   */
  backoffSeconds?: number
  /**
   * Named prepared statements (postgres.js `prepare`), off unless asked for.
   * Off, postgres.js sends every statement that carries a parameter as two
   * round trips — a Parse and Describe to learn the parameters' types, then
   * the Bind and Execute — and sends nothing behind it meanwhile; on, a
   * statement the connection has prepared before is one. Only a session
   * holds a prepared statement: the direct connection or the session pooler,
   * never the transaction pooler on 6543 (#707).
   */
  prepare?: boolean
}

/** The pool size when none is asked for: postgres.js's own default, restated so a process can say what it runs at. */
export const DEFAULT_POOL_MAX = 10

export function createDb(
  url: string,
  { max = DEFAULT_POOL_MAX, onnotice = () => {}, searchPath, connectTimeoutSeconds, backoffSeconds, prepare = false }: ClientOptions = {},
): Database {
  // prepare: false unless asked keeps a client valid behind Supabase's
  // transaction pooler, where named prepared statements are not supported; the
  // API's request pool asks, on a URL its environment holds to a session
  // (#707). Migrations are a different matter (see migrate.ts).
  const sql = postgres(url, {
    max,
    prepare,
    onnotice,
    ...(searchPath === undefined ? {} : { connection: { search_path: searchPath } }),
    ...(connectTimeoutSeconds === undefined ? {} : { connect_timeout: connectTimeoutSeconds }),
    // postgres.js takes a number at run time but types only the function form.
    ...(backoffSeconds === undefined ? {} : { backoff: () => backoffSeconds }),
  })
  const client = prepare ? preparing(sql, statementBudget(PREPARED_STATEMENTS_MAX)) : sql
  const db = drizzle({ client, schema, casing: CASING })
  let closing: Promise<void> | undefined
  return {
    db,
    sql: client,
    close: () => (closing ??= sql.end({ timeout: POOL_END_MS / 1_000 })),
  }
}

/**
 * How many distinct statements a preparing pool names, at most: each
 * connection holds a server-side copy of every one it has run, for its
 * lifetime, and a statement whose text varies (an `in` list's length) would
 * otherwise grow that without end. Past the budget a new text runs unnamed,
 * as an unprepared pool's does; the texts already named stay named.
 */
export const PREPARED_STATEMENTS_MAX = 500

/** Whether a statement's text may be named: yes for a text already named, and for a new one while the budget lasts. */
export function statementBudget(max: number): (text: string) => boolean {
  const named = new Set<string>()
  return (text) => {
    if (named.has(text)) return true
    if (named.size >= max) return false
    named.add(text)
    return true
  }
}

/**
 * The instance Drizzle is handed where the pool prepares (#707). Drizzle sends
 * every statement through `unsafe`, which postgres.js leaves unprepared unless
 * the call asks, so the asking is added here, on the pool and on every
 * transaction and savepoint it opens; everything else is the instance itself.
 */
function preparing(sql: Sql, mayName: (text: string) => boolean): Sql {
  return new Proxy(sql, {
    get(target, key) {
      if (key === "unsafe") {
        return (text: string, args?: unknown[], options?: Record<string, unknown>) => target.unsafe(text, args as never, { prepare: mayName(text), ...options })
      }
      if (key === "begin" || key === "savepoint") {
        const open = Reflect.get(target, key) as (...args: unknown[]) => unknown
        return (...args: unknown[]) => {
          const work = args.pop() as (scoped: Sql) => unknown
          return open(...args, (scoped: Sql) => work(preparing(scoped, mayName)))
        }
      }
      return Reflect.get(target, key)
    },
  })
}
