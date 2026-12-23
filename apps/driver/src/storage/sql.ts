// The little of SQLite the native Driver App's two stores ask for (ADR-0014):
// statements with positional values, rows back, and a transaction. The app
// hands them expo-sqlite (open.ts); their tests hand them Node's own SQLite,
// so the SQL the phone runs is the SQL the tests ran.
//
// A connection takes one statement at a time, and a transaction is the
// connection's, not the caller's: a statement another caller ran while a
// transaction's task was waiting would join it, and be rolled back with it.
// So `inOrder` runs everything asked of a connection one after another, a
// transaction's statements as one turn, and the stores never meet the
// question.

/** A value SQLite binds and answers: text, a number, a BLOB's bytes, or null. */
export type SqlValue = string | number | Uint8Array | null

/** What a statement runs through: the connection, or the transaction it is inside. */
export type SqlStatements = {
  run: (source: string, values?: readonly SqlValue[]) => Promise<void>
  all: <Row>(source: string, values?: readonly SqlValue[]) => Promise<Row[]>
}

/** A connection as a SQLite binding gives it: no order of its own. */
export type SqlConnection = SqlStatements & {
  /** Runs statements that bind nothing: the schema, and a transaction's bounds. */
  exec: (source: string) => Promise<void>
  close: () => void
}

export type Sql = SqlConnection & {
  /** Runs the task's statements as one transaction: all of them, or none. The task runs its statements through what it is handed. */
  transaction: (task: (inside: SqlStatements) => Promise<void>) => Promise<void>
}

export function inOrder(connection: SqlConnection): Sql {
  let last: Promise<unknown> = Promise.resolve()
  const turn = <Result>(work: () => Promise<Result>): Promise<Result> => {
    const result = last.then(work)
    // A failed statement is its caller's to hear of; the next turn still comes.
    last = result.catch(() => undefined)
    return result
  }
  return {
    exec: (source) => turn(() => connection.exec(source)),
    run: (source, values) => turn(() => connection.run(source, values)),
    all: <Row>(source: string, values?: readonly SqlValue[]) => turn(() => connection.all<Row>(source, values)),
    transaction: (task) =>
      turn(async () => {
        await connection.exec("BEGIN IMMEDIATE")
        try {
          await task({ run: connection.run, all: connection.all })
          await connection.exec("COMMIT")
        } catch (error) {
          await connection.exec("ROLLBACK").catch(() => undefined)
          throw error
        }
      }),
    // After whatever was already asked: a statement in flight is not cut off.
    close: () => void turn(async () => connection.close()),
  }
}
