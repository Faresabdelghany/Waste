// What the web's public variables turn on (Issue #81): the API by its URL
// alone, password sign-in by the project and its key together.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { apiConfigOf, authConfigOf } from "../config"

describe("the public configuration", () => {
  test("the API is configured by its public URL alone, a trailing slash dropped; unset is off", () => {
    assert.deepEqual(apiConfigOf({ NEXT_PUBLIC_WASTE_API_URL: "http://127.0.0.1:3001/" }), { baseUrl: "http://127.0.0.1:3001" })
    assert.deepEqual(apiConfigOf({ NEXT_PUBLIC_WASTE_API_URL: "/waste-api" }), { baseUrl: "/waste-api" })
    assert.equal(apiConfigOf({ NEXT_PUBLIC_WASTE_API_URL: "  " }), null)
    assert.equal(apiConfigOf({}), null)
  })

  test("password sign-in needs both the project and its key", () => {
    assert.deepEqual(authConfigOf({ NEXT_PUBLIC_SUPABASE_URL: "https://p.supabase.co/", NEXT_PUBLIC_SUPABASE_ANON_KEY: "k" }), { supabaseUrl: "https://p.supabase.co", anonKey: "k" })
    assert.equal(authConfigOf({ NEXT_PUBLIC_SUPABASE_URL: "https://p.supabase.co" }), null)
    assert.equal(authConfigOf({ NEXT_PUBLIC_SUPABASE_ANON_KEY: "k" }), null)
  })
})
