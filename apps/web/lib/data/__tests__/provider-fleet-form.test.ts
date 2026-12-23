import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { FleetOptions } from "@waste/contracts/fleet"

import { unheldServerId } from "@/lib/api/records/places"
import { moduleAt } from "@/lib/modules/keys"
import type { ProviderForm } from "@/lib/modules/spec"

import type { BusinessFormSchema } from "../business-form-types"
import { fleetOptionsOf, NO_HELD_PROJECT, withProviderPickers, withProviderStamps } from "../provider-fleet-form"

const PROJECT = "01a0d2a4-a280-7001-8000-000000000001"
const TYPE = "01a0d2a4-a280-7002-8000-000000000002"
const FRACTION = "01a0d2a4-a280-7003-8000-000000000003"
const DEPOT = "01a0d2a4-a280-7004-8000-000000000004"
const OTHER_PROJECT = "01a0d2a4-a280-7001-8000-000000000005"
const OTHER_DEPOT = "01a0d2a4-a280-7004-8000-000000000006"
const options: FleetOptions = {
  projects: [{ id: PROJECT, name: "Copenhagen Central" }],
  vehicleTypes: [{ id: TYPE, name: "Rear loader" }],
  wasteFractions: [{ id: FRACTION, name: "Residual waste" }],
  depots: [{ id: DEPOT, name: "Nordhavn depot", projectId: PROJECT }],
}

const schema: BusinessFormSchema = {
  key: "fleet.vehicles",
  mode: "create",
  recordKind: "Vehicle or trailer",
  title: "Create vehicle or trailer",
  description: "Add a vehicle or trailer.",
  submitLabel: "Create",
  sections: [
    {
      id: "one",
      title: "One",
      fields: [
        { id: "projectId", label: "Project access", type: "select", required: true, relation: moduleAt("configure.organization") },
        { id: "vehicleType", label: "Vehicle or trailer type", type: "select", required: true, relation: moduleAt("configure.master") },
        { id: "wasteFractionIds", label: "Compatible waste fractions", type: "multiselect", relation: moduleAt("configure.master") },
        { id: "linkedUserId", label: "Linked user account", type: "select", relation: moduleAt("configure.access") },
        { id: "homeDepotId", label: "Home depot", type: "select", relation: moduleAt("resources.depots") },
        { id: "registrationNumber", label: "Registration", type: "text" },
      ],
    },
  ],
}

const vehicleForm: ProviderForm = {
  description: "Own fleet",
  hides: [],
  stamps: { ownershipType: "service-provider" },
  named: { projectId: "projects", vehicleType: "vehicleTypes", wasteFractionIds: "wasteFractions", homeDepotId: "depots" },
  relations: { linkedUserId: moduleAt("service-providers.service-provider-workspace") },
}

const field = (form: BusinessFormSchema, id: string) => form.sections[0].fields.find((candidate) => candidate.id === id)

describe("a Service Provider's own fleet forms", () => {
  test("pick the project, the type and the fractions by name from the fleet options, valued as the web ids their own rows carry", () => {
    const form = withProviderPickers(schema, vehicleForm, options)
    assert.deepEqual(field(form, "projectId")?.options, [{ value: `project-${PROJECT}`, label: "Copenhagen Central" }])
    assert.equal(field(form, "projectId")?.relation, undefined)
    assert.equal(field(form, "projectId")?.defaultValue, `project-${PROJECT}`, "one project held: it is the one")
    assert.deepEqual(field(form, "vehicleType")?.options, [{ value: `vehicle-type-${TYPE}`, label: "Rear loader" }])
    assert.deepEqual(field(form, "wasteFractionIds")?.options, [{ value: `fraction-${FRACTION}`, label: "Residual waste" }])
    assert.deepEqual(field(form, "linkedUserId")?.relation, moduleAt("service-providers.service-provider-workspace"), "the login from its own team")
    assert.deepEqual(field(form, "registrationNumber"), schema.sections[0].fields[5])
    // Each picked value is what the adapters read back as the row's server id.
    for (const [id, prefix] of [[PROJECT, "project"], [TYPE, "vehicle-type"], [FRACTION, "fraction"]] as const) assert.equal(unheldServerId(`${prefix}-${id}`, prefix), id)
  })

  test("pick the home depot by name among the depots of the project picked in the form, each a depot's web id", () => {
    const two: FleetOptions = {
      ...options,
      projects: [...options.projects, { id: OTHER_PROJECT, name: "Harbor" }],
      depots: [...options.depots, { id: OTHER_DEPOT, name: "Havnen depot", projectId: OTHER_PROJECT }],
    }
    const depot = field(withProviderPickers(schema, vehicleForm, two), "homeDepotId")
    assert.equal(depot?.relation, undefined)
    assert.deepEqual(depot?.options, [
      { value: `depot-${DEPOT}`, label: "Nordhavn depot" },
      { value: `depot-${OTHER_DEPOT}`, label: "Havnen depot" },
    ])
    assert.deepEqual(depot?.optionsBy, {
      fieldId: "projectId",
      options: { [`project-${PROJECT}`]: [{ value: `depot-${DEPOT}`, label: "Nordhavn depot" }], [`project-${OTHER_PROJECT}`]: [{ value: `depot-${OTHER_DEPOT}`, label: "Havnen depot" }] },
    })
    assert.equal(depot?.defaultValue, undefined, "a depot is optional: none is picked for him")
    assert.equal(unheldServerId(`depot-${DEPOT}`, "depot"), DEPOT)
  })

  test("offer nothing while the options are read, and say why where the provider holds no award", () => {
    assert.deepEqual(fleetOptionsOf("projects", null), [])
    assert.equal(field(withProviderPickers(schema, vehicleForm, null), "projectId")?.emptyLabel, undefined)
    assert.equal(field(withProviderPickers(schema, vehicleForm, { ...options, projects: [] }), "projectId")?.emptyLabel, NO_HELD_PROJECT)
  })

  test("leave a form whose provider form names no pickers as it was", () => {
    assert.equal(withProviderPickers(schema, { description: "", hides: [] }, options), schema)
  })

  test("stamp a create with the account's own provider and the form's stamps, over anything typed", () => {
    assert.deepEqual(withProviderStamps({ registrationNumber: "NR 1", serviceProviderId: "service-provider-other", ownershipType: "company" }, vehicleForm, "service-provider-mine"), {
      registrationNumber: "NR 1",
      serviceProviderId: "service-provider-mine",
      ownershipType: "service-provider",
    })
    const plain = { firstName: "Ida" }
    assert.equal(withProviderStamps(plain, { description: "", hides: [] }, "service-provider-mine"), plain, "a form with no stamps (the team's invite) is untouched")
  })

  test("pass only a server row's spelling unheld: a fixture id or another prefix is no id", () => {
    assert.equal(unheldServerId("project-copenhagen", "project"), undefined)
    assert.equal(unheldServerId(`fraction-${FRACTION}`, "project"), undefined)
    assert.equal(unheldServerId(`project-${PROJECT}x`, "project"), undefined)
  })
})
