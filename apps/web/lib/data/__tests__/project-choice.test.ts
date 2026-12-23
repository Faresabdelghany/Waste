// The office's project switcher and the lists' Project facet (insight-4): what
// the browser keeps and reads back, when the switcher and the facet are
// offered, and which rows a Project pick keeps.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { persistedStore } from "@/lib/persisted-store"

import {
  ALL_PROJECTS_LABEL,
  chosenProjectScope,
  keepsRowProjects,
  matchesProjectFacet,
  narrowingLabel,
  parseKeptProjectChoice,
  projectChoiceLabel,
  projectChoiceOffered,
  projectChoiceOptions,
  projectFacetOf,
  scopeOfServerId,
  serverIdOfScope,
  type KeptProjectChoice,
} from "../project-choice"
import { ALL_PROJECTS } from "../project-scope"

const CENTRAL = { id: "project-central", name: "Copenhagen Central" }
const HARBOR = { id: "project-harbor", name: "Harbor Commercial" }
const CAIRO = { id: "project-cairo", name: "Cairo Operations" }
const PROJECTS = [CENTRAL, HARBOR, CAIRO]

function memoryStorage(): Storage {
  const items = new Map<string, string>()
  return {
    get length() {
      return items.size
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, value),
  }
}

describe("the kept choice", () => {
  test("reads back what was kept, through the persisted store", () => {
    const storage = memoryStorage()
    const store = persistedStore<KeptProjectChoice>("waste.project-choice.v1", { parse: parseKeptProjectChoice, storage: () => storage })
    assert.equal(store.read(), null)
    assert.equal(store.write({ userId: "user-1", projectId: "project-harbor" }), true)
    assert.deepEqual(store.read(), { userId: "user-1", projectId: "project-harbor" })
    store.forget()
    assert.equal(store.read(), null)
  })

  test("refuses what no writer of ours produced", () => {
    assert.equal(parseKeptProjectChoice('{"userId":"user-1","projectId":"harbor"}'), null)
    assert.equal(parseKeptProjectChoice('{"projectId":"project-harbor"}'), null)
    assert.equal(parseKeptProjectChoice('"project-harbor"'), null)
    assert.equal(parseKeptProjectChoice("null"), null)
    const storage = memoryStorage()
    storage.setItem("waste.project-choice.v1", "{not json")
    const store = persistedStore<KeptProjectChoice>("waste.project-choice.v1", { parse: parseKeptProjectChoice, storage: () => storage })
    assert.equal(store.read(), null)
  })
})

describe("the scope the switcher puts in force", () => {
  const kept: KeptProjectChoice = { userId: "user-1", projectId: "project-harbor" }

  test("is the kept project for the login that kept it", () => {
    assert.equal(chosenProjectScope(kept, "user-1", PROJECTS), "project-harbor")
  })

  test("is every project for another login, a project no longer the account's, nothing kept, or /me unread", () => {
    assert.equal(chosenProjectScope(kept, "user-2", PROJECTS), ALL_PROJECTS)
    assert.equal(chosenProjectScope(kept, "user-1", [CENTRAL, CAIRO]), ALL_PROJECTS)
    assert.equal(chosenProjectScope(null, "user-1", PROJECTS), ALL_PROJECTS)
    assert.equal(chosenProjectScope(kept, undefined, PROJECTS), ALL_PROJECTS)
  })

  test("is every project for an account of one project or none, which is offered no switcher", () => {
    assert.equal(projectChoiceOffered([HARBOR]), false)
    assert.equal(projectChoiceOffered([]), false)
    assert.equal(projectChoiceOffered(PROJECTS), true)
    assert.equal(chosenProjectScope(kept, "user-1", [HARBOR]), ALL_PROJECTS)
  })

  test("is read as All projects or the project's name, the projects listed by name", () => {
    assert.equal(projectChoiceLabel(ALL_PROJECTS, PROJECTS), ALL_PROJECTS_LABEL)
    assert.equal(projectChoiceLabel("project-harbor", PROJECTS), "Harbor Commercial")
    assert.deepEqual(projectChoiceOptions(PROJECTS).map((project) => project.name), ["Cairo Operations", "Copenhagen Central", "Harbor Commercial"])
  })
})

describe("the Project facet", () => {
  const central = { projectIds: [CENTRAL.id] }
  const harbor = { projectIds: [HARBOR.id] }
  const companyWide = { projectIds: [] }
  const unscoped = {}
  const rows = [central, harbor, companyWide, unscoped]

  test("offers the account's projects by name, whatever the rows hold", () => {
    const facet = projectFacetOf(PROJECTS, ALL_PROJECTS, [central])
    assert.deepEqual(facet?.options, ["Cairo Operations", "Copenhagen Central", "Harbor Commercial"])
    assert.deepEqual(facet?.values(harbor), ["Harbor Commercial"])
  })

  test("is not offered to an account of one project or none, under a chosen project, or over rows of no project", () => {
    assert.equal(projectFacetOf([HARBOR], ALL_PROJECTS, rows), null)
    assert.equal(projectFacetOf([], ALL_PROJECTS, rows), null)
    assert.equal(projectFacetOf(PROJECTS, "project-harbor", rows), null)
    assert.equal(projectFacetOf(PROJECTS, ALL_PROJECTS, [companyWide, unscoped]), null)
  })

  test("keeps a row of a chosen project and every row of no project", () => {
    const facet = projectFacetOf(PROJECTS, ALL_PROJECTS, rows)
    assert.deepEqual(
      rows.filter((row) => matchesProjectFacet(row, ["Harbor Commercial"], facet)),
      [harbor, companyWide, unscoped],
    )
    assert.deepEqual(
      rows.filter((row) => matchesProjectFacet(row, ["Harbor Commercial", "Copenhagen Central"], facet)),
      rows,
    )
  })

  test("keeps every row while nothing is chosen or no facet is offered", () => {
    const facet = projectFacetOf(PROJECTS, ALL_PROJECTS, rows)
    assert.equal(rows.every((row) => matchesProjectFacet(row, [], facet)), true)
    assert.equal(rows.every((row) => matchesProjectFacet(row, ["Harbor Commercial"], null)), true)
  })
})

describe("one choice across the office (the Dashboard, Settings, the map)", () => {
  const OWN = [
    { ...CENTRAL, serverId: "01-central" },
    { ...HARBOR, serverId: "02-harbor" },
    { ...CAIRO, serverId: "03-cairo" },
  ]

  test("a scope is asked by the API's id, and a control naming projects by it chooses the scope", () => {
    assert.equal(serverIdOfScope("project-harbor", OWN), "02-harbor")
    assert.equal(serverIdOfScope(ALL_PROJECTS, OWN), undefined)
    assert.equal(scopeOfServerId("02-harbor", OWN), "project-harbor")
    assert.equal(scopeOfServerId(null, OWN), ALL_PROJECTS)
    assert.equal(scopeOfServerId("99-not-mine", OWN), ALL_PROJECTS)
  })

  test("a row naming its projects by id is kept when it names the chosen one or none", () => {
    assert.equal(keepsRowProjects("02-harbor", "02-harbor"), true)
    assert.equal(keepsRowProjects("01-central", "02-harbor"), false)
    assert.equal(keepsRowProjects(["01-central", "02-harbor"], "02-harbor"), true)
    assert.equal(keepsRowProjects([], "02-harbor"), true)
    assert.equal(keepsRowProjects(null, "02-harbor"), true)
    assert.equal(keepsRowProjects("01-central", undefined), true)
  })

  test("a narrowed surface names the chosen project, and nothing on every project", () => {
    assert.equal(narrowingLabel("project-harbor", OWN), "Harbor Commercial")
    assert.equal(narrowingLabel(ALL_PROJECTS, OWN), undefined)
  })
})
