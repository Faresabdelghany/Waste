// What this app's tests use of Node 22 that the workspace's @types/node does
// not declare yet: it is held at 22.0, where the API's own declarations stand
// (apps/api/src/__tests__/app.test.ts), and `node:sqlite` came with 22.5,
// `zlib.crc32` with 22.2 — both inside the root's `engines`. No more is
// declared than is called.
declare module "node:sqlite" {
  export type SQLInputValue = null | number | bigint | string | Uint8Array
  export type SQLOutputValue = null | number | bigint | string | Uint8Array

  export class StatementSync {
    run(...values: SQLInputValue[]): { changes: number | bigint; lastInsertRowid: number | bigint }
    all(...values: SQLInputValue[]): Record<string, SQLOutputValue>[]
  }

  export class DatabaseSync {
    constructor(location: string)
    exec(source: string): void
    prepare(source: string): StatementSync
    close(): void
  }
}

declare module "node:zlib" {
  /** The CRC-32 of the bytes, continued from `value` where one is given. */
  function crc32(data: string | Uint8Array, value?: number): number
}
