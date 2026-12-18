// The Command Queue's storage on a phone (ADR-0014), over Node's SQLite: one
// database with the installation id minted once and the queue keyed by each
// command's id, read back in the order the ids give, a photo's bytes beside
// its command — what the web's IndexedDB store is tested for
// (@waste/driver-app, command-queue.test.ts), held by the phone's.
import assert from "node:assert/strict"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"

import type { QueueEntry } from "@waste/driver-app/command-queue"

import { openCommandQueue } from "../command-queue"
import { nodeSql } from "./node-sql"

const entry = (deviceId: string, id: string, overrides: Partial<QueueEntry> = {}): QueueEntry => ({
  owner: "driver-login",
  state: "ready",
  command: { id, kind: "pause", routeId: "route-1", occurredAt: "2027-01-15T08:00:00.000Z", deviceId, body: {} },
  ...overrides,
})

const file = () => join(mkdtempSync(join(tmpdir(), "waste-driver-queue-")), "queue.db")

describe("the installation id", () => {
  test("is minted once and read back on every later open", async () => {
    const path = file()
    const first = await openCommandQueue(nodeSql(path), { mintDeviceId: () => "android-first" })
    assert.equal(first.deviceId, "android-first")
    first.close()
    const second = await openCommandQueue(nodeSql(path), { mintDeviceId: () => "android-never-used" })
    assert.equal(second.deviceId, "android-first")
    second.close()
  })

  test("is a new device's once the app's files are gone", async () => {
    const before = await openCommandQueue(nodeSql(), { mintDeviceId: () => "ios-before" })
    const after = await openCommandQueue(nodeSql(), { mintDeviceId: () => "ios-after" })
    assert.equal(before.deviceId, "ios-before")
    assert.equal(after.deviceId, "ios-after")
  })
})

describe("the queue", () => {
  test("keeps each command as its own row and lists them by id, whatever order they were written in", async () => {
    const queue = await openCommandQueue(nodeSql(), { mintDeviceId: () => "android-a" })
    await queue.put(entry("android-a", "0190-b"))
    await queue.put(entry("android-a", "0190-a"))
    await queue.put(entry("android-a", "0190-c"))
    assert.deepEqual(
      (await queue.list()).map((row) => row.command.id),
      ["0190-a", "0190-b", "0190-c"],
    )
  })

  test("rewrites a row in place when the same command is put again", async () => {
    const queue = await openCommandQueue(nodeSql(), { mintDeviceId: () => "android-a" })
    await queue.put(entry("android-a", "0190-a", { state: "location-pending" }))
    await queue.put(entry("android-a", "0190-a", { state: "ready" }))
    assert.deepEqual(
      (await queue.list()).map((row) => [row.command.id, row.state]),
      [["0190-a", "ready"]],
    )
  })

  test("reads a command back exactly as it was written: the envelope, whose tap it was, and its state", async () => {
    const queue = await openCommandQueue(nodeSql(), { mintDeviceId: () => "android-a" })
    const written = entry("android-a", "0190-a", {
      owner: "freja-login",
      state: "location-pending",
      command: { id: "0190-a", kind: "arrive", routeId: "route-1", occurredAt: "2027-01-15T08:00:00.000Z", deviceId: "android-a", body: { pickupId: "pickup-1", location: { type: "Point", coordinates: [12.58, 55.7] }, accuracyM: 8 } },
    })
    await queue.put(written)
    assert.deepEqual(await queue.list(), [written])
  })

  test("removes answered commands by id and leaves the rest", async () => {
    const queue = await openCommandQueue(nodeSql(), { mintDeviceId: () => "android-a" })
    for (const id of ["0190-a", "0190-b", "0190-c"]) await queue.put(entry("android-a", id))
    await queue.remove(["0190-a", "0190-c", "0190-never-there"])
    await queue.remove([])
    assert.deepEqual(
      (await queue.list()).map((row) => row.command.id),
      ["0190-b"],
    )
  })

  test("survives the app: a reopened database holds what the last one wrote", async () => {
    const path = file()
    const first = await openCommandQueue(nodeSql(path), { mintDeviceId: () => "android-a" })
    await first.put(entry("android-a", "0190-a"))
    first.close()
    const second = await openCommandQueue(nodeSql(path), { mintDeviceId: () => "android-b" })
    assert.deepEqual(
      (await second.list()).map((row) => row.command.id),
      ["0190-a"],
    )
    second.close()
  })

  test("lists only this installation's rows", async () => {
    const queue = await openCommandQueue(nodeSql(), { mintDeviceId: () => "android-a" })
    await queue.put(entry("android-a", "0190-a"))
    await queue.put(entry("android-other", "0190-b"))
    assert.deepEqual(
      (await queue.list()).map((row) => row.command.id),
      ["0190-a"],
    )
  })
})

describe("a photo's or a signature's bytes", () => {
  const bytes = Uint8Array.from([0xff, 0xd8, 0xff, 0x00, 0x01, 0x80, 0x7f]).buffer

  test("ride beside their command and come back byte for byte", async () => {
    const queue = await openCommandQueue(nodeSql(), { mintDeviceId: () => "android-a" })
    await queue.put(
      entry("android-a", "0190-a", {
        command: { id: "0190-a", kind: "add-photo", routeId: "route-1", occurredAt: "2027-01-15T08:00:00.000Z", deviceId: "android-a", body: { pickupId: "pickup-1", objectKey: "" } },
        object: { extension: "jpg", contentType: "image/jpeg", bytes },
      }),
    )
    const [row] = await queue.list()
    assert.deepEqual(row?.object?.extension, "jpg")
    assert.deepEqual(row?.object?.contentType, "image/jpeg")
    assert.ok(row?.object?.bytes instanceof ArrayBuffer)
    assert.deepEqual([...new Uint8Array(row.object.bytes)], [...new Uint8Array(bytes)])
  })

  test("leave the row once Storage has them: the command put again without them keeps the key alone", async () => {
    const queue = await openCommandQueue(nodeSql(), { mintDeviceId: () => "android-a" })
    const command = { id: "0190-a", kind: "add-signature", routeId: "route-1", occurredAt: "2027-01-15T08:00:00.000Z", deviceId: "android-a", body: { pickupId: "pickup-1", objectKey: "" } } as const
    await queue.put(entry("android-a", "0190-a", { command, object: { extension: "png", contentType: "image/png", bytes } }))
    await queue.put(entry("android-a", "0190-a", { command: { ...command, body: { pickupId: "pickup-1", objectKey: "company/route-1/0190-a.png" } } }))
    const [row] = await queue.list()
    assert.equal(row?.object, undefined)
    assert.deepEqual(row?.command.body, { pickupId: "pickup-1", objectKey: "company/route-1/0190-a.png" })
  })
})
