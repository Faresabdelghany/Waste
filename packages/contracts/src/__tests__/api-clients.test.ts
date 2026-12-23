import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { ApiClient, ApiClientCreate, ApiClientPatch, ApiKey, ApiKeyMinted } from "../api-clients"
import { refusesAnEmptyPatch, refusesWhatTheServerOwns } from "./expect"

const ID = "01a0d3a5-e5e0-7000-8000-000000000001"
const OTHER = "01a0d3a5-e5e0-7000-8000-000000000002"
const PROJECT = "01a0d3a5-e5e0-7000-8000-000000000003"
const STAMP = "2026-12-11T09:00:00.000Z"

describe("ApiClient", () => {
  test("is a name, a role and one project, active or deactivated, and never invited", () => {
    const client = { id: ID, name: "Gate system", roleId: OTHER, projectId: PROJECT, status: "active", deactivatedAt: null, createdAt: STAMP, updatedAt: STAMP }
    assert.deepEqual(ApiClient.parse(client), client)
    assert.equal(ApiClient.safeParse({ ...client, status: "invited" }).success, false)
  })

  test("a create names the name, the role and the project, and refuses what the server owns", () => {
    const body = { name: "Gate system", roleId: OTHER, projectId: PROJECT }
    assert.deepEqual(ApiClientCreate.parse(body), body)
    assert.equal(ApiClientCreate.safeParse({ name: "Gate system", roleId: OTHER }).success, false)
    refusesWhatTheServerOwns(ApiClientCreate, body)
  })

  test("a patch moves the name or the role, never the project, and something", () => {
    assert.deepEqual(ApiClientPatch.parse({ roleId: OTHER }), { roleId: OTHER })
    assert.equal(ApiClientPatch.safeParse({ projectId: PROJECT }).success, false)
    refusesAnEmptyPatch(ApiClientPatch)
  })
})

describe("ApiKey", () => {
  const key = { id: ID, apiClientId: OTHER, hint: "a1B_", status: "active", revokedAt: null, createdAt: STAMP, updatedAt: STAMP }

  test("carries a hint of four characters and never the key", () => {
    assert.deepEqual(ApiKey.parse(key), key)
    assert.equal(ApiKey.safeParse({ ...key, hint: "a1B_x" }).success, false)
    assert.equal("key" in ApiKey.shape, false)
  })

  test("is answered whole once, beside its row, and the whole key begins wsk_", () => {
    assert.equal(ApiKeyMinted.safeParse({ apiKey: key, key: "wsk_abc" }).success, true)
    assert.equal(ApiKeyMinted.safeParse({ apiKey: key, key: "eyJhbGciOi" }).success, false)
  })
})
