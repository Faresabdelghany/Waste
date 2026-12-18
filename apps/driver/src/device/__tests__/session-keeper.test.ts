// The phone's keystore as the session's keeper (ADR-0014), over a store in memory.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { ApiSession } from "@waste/client/auth"

import { createSessionKeeper, SESSION_KEYS, type SecureStore } from "../session-keeper"

const session = (n = 1): ApiSession => ({ accessToken: `header.payload-${n}.signature-of-token-${n}`, refreshToken: `refresh-${n}`, expiresAt: 1_800_000_000_000 + n, email: "mads@kystbyen.test", userId: "user-1" })

function memory() {
  const items = new Map<string, string>()
  const log: string[] = []
  const store: SecureStore = {
    getItemAsync: async (key) => items.get(key) ?? null,
    setItemAsync: async (key, value) => {
      log.push(`set ${key}`)
      items.set(key, value)
    },
    deleteItemAsync: async (key) => {
      log.push(`delete ${key}`)
      items.delete(key)
    },
  }
  return { store, items, log }
}

describe("the session's keeper", () => {
  test("reads nothing on a phone that kept nothing", async () => {
    assert.equal(await createSessionKeeper(memory().store).read(), null)
  })

  test("reads back the session it wrote, whole, with the token under a key of its own", async () => {
    const { store, items } = memory()
    const keeper = createSessionKeeper(store)
    await keeper.write(session())
    assert.deepEqual(await keeper.read(), session())
    assert.equal(items.get(SESSION_KEYS.access), session().accessToken)
    assert.equal(items.get(SESSION_KEYS.rest)?.includes(session().accessToken), false)
    await keeper.write({ ...session(2), refreshToken: null, email: null, userId: null })
    assert.deepEqual(await keeper.read(), { ...session(2), refreshToken: null, email: null, userId: null })
  })

  test("forgets the session, the part that makes it readable first", async () => {
    const { store, items, log } = memory()
    const keeper = createSessionKeeper(store)
    await keeper.write(session())
    log.length = 0
    await keeper.write(null)
    assert.deepEqual(log, [`delete ${SESSION_KEYS.rest}`, `delete ${SESSION_KEYS.access}`])
    assert.equal(items.size, 0)
    assert.equal(await keeper.read(), null)
  })

  test("a write cut short between its two keys reads as no session, never as one token under another's refresh", async () => {
    const { store, items } = memory()
    const keeper = createSessionKeeper(store)
    await keeper.write(session(1))
    const cut: SecureStore = { ...store, setItemAsync: async (key, value) => (key === SESSION_KEYS.access ? Promise.reject(new Error("the app was closed")) : store.setItemAsync(key, value)) }
    await assert.rejects(createSessionKeeper(cut).write(session(2)))
    assert.equal(items.get(SESSION_KEYS.access), session(1).accessToken)
    assert.equal(await keeper.read(), null)
  })

  test("reads what it cannot make sense of as no session", async () => {
    for (const rest of ["", "not json", "null", "[]", JSON.stringify({ refreshToken: 5, expiresAt: 1, email: null, userId: null, accessTail: "x" }), JSON.stringify({ refreshToken: null, expiresAt: "soon", email: null, userId: null, accessTail: "x" })]) {
      const { store, items } = memory()
      items.set(SESSION_KEYS.access, session().accessToken)
      items.set(SESSION_KEYS.rest, rest)
      assert.equal(await createSessionKeeper(store).read(), null, rest)
    }
    const half = memory()
    half.items.set(SESSION_KEYS.access, session().accessToken)
    assert.equal(await createSessionKeeper(half.store).read(), null)
  })
})
