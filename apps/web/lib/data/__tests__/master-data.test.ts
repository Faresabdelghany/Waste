// The master data pane's own rules (#176): which kind a record is, read the
// way the adapters own it; the forms; the records the pane writes; and
// the cadence a frequency's numbers spell.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { workspaceHref } from "../workspace-href"
import { MODULES } from "@/lib/modules/manifest"
import { getModuleDefinition, type BusinessRecord } from "../business-modules"
import { getBusinessFormSchema } from "../business-form-schemas"
import { settingsHref } from "@/lib/modules/settings-panes"
import { WASTE_TREATMENTS } from "@waste/domain/registry/vocabulary"

import {
  cadenceLabel,
  createMasterDataRecord,
  DENSITY_REFUSAL,
  MASTER_DATA_KINDS,
  MASTER_DATA_MODULE,
  masterDataEditSchema,
  masterDataFieldErrors,
  masterDataFormValues,
  masterDataKindForField,
  masterDataKindOf,
  masterDataRelationOptions,
  masterDataSchema,
  NO_TREATMENT,
  SERVICE_SECONDS_REFUSAL,
  TREATMENT_LABELS,
  updateMasterDataRecord,
  WASTE_CODE_REFUSAL,
} from "../master-data"

const lookups = { projectName: (id: string) => (id === "project-copenhagen" ? "Copenhagen Central" : undefined), containerTypeName: (id: string) => (id === "container-type-1" ? "Two-wheel bin · 240 L" : undefined) }
const write = { now: 1700000000000, actorName: "Olivia Larsen", lookups }

describe("the master data module", () => {
  test("is one seam: the configure.master module, its Settings pane and its href", () => {
    assert.deepEqual(MASTER_DATA_MODULE, { workspaceId: "configure", moduleId: "master" })
    assert.ok(getModuleDefinition(MASTER_DATA_MODULE))
    assert.deepEqual(MODULES["configure.master"].shown, { pane: "master-data" })
    assert.equal(settingsHref("master-data"), "/settings?pane=master-data")
    assert.equal(settingsHref("master-data", { kind: "container-type" }), "/settings?pane=master-data&kind=container-type")
    // The generic registry keeps no create form for the module: the pane's forms are local, so fixture mode gains no button it never had.
    assert.equal(getBusinessFormSchema("configure", "master")?.mode, "disabled")
  })

  test("a record's kind is its id prefix first, then the typed kind it carries, and nothing for a record that is neither", () => {
    const neither: BusinessRecord = { id: "master-fractions", name: "Waste fractions", context: "", status: "Effective", owner: "", value: "", updated: "Now", description: "", facts: {}, related: [], source: "Office workspace", freshness: "Now" }
    assert.equal(masterDataKindOf(neither), null)
    const byPrefix = (id: string): BusinessRecord => ({ ...neither, id, name: id })
    assert.equal(masterDataKindOf(byPrefix("fraction-01")), "waste-fraction")
    assert.equal(masterDataKindOf(byPrefix("container-type-01")), "container-type")
    assert.equal(masterDataKindOf(byPrefix("frequency-01")), "service-frequency")
    assert.equal(masterDataKindOf(byPrefix("vehicle-type-01")), "vehicle-type")
    assert.equal(masterDataKindOf({ ...neither, id: "master-renamed", submittedValues: { kind: "waste-fraction" } }), "waste-fraction", "a row the pane minted is known by the kind it typed")
    assert.equal(masterDataKindOf({ ...neither, id: "master-renamed", submittedValues: { kind: "something-else" } }), null)
  })

  test("a picker's field says which list it wants, by the field's name, and nothing for a field that names no kind", () => {
    assert.equal(masterDataKindForField("materialFraction"), "waste-fraction")
    assert.equal(masterDataKindForField("plannedFraction"), "waste-fraction")
    assert.equal(masterDataKindForField("acceptedFractionId"), "waste-fraction")
    assert.equal(masterDataKindForField("vehicleType"), "vehicle-type")
    assert.equal(masterDataKindForField("containerTypeIds"), "container-type")
    assert.equal(masterDataKindForField("serviceFrequencyId"), "service-frequency")
    assert.equal(masterDataKindForField("reasonCode"), null)
    assert.equal(masterDataKindForField("fuelOrEnergyType"), null)
  })
})

describe("the four forms", () => {
  test("each names its kind's fields, the name as the record's name, and creates a row in force", () => {
    for (const kind of MASTER_DATA_KINDS) {
      const schema = masterDataSchema(kind)
      assert.equal(schema.key, "configure.master")
      assert.equal(schema.nameField, "name")
      assert.equal(schema.execution?.initialStatus, "Effective")
      const ids = schema.sections.flatMap((section) => section.fields.map((field) => field.id))
      assert.ok(ids.includes("name"), kind)
      assert.ok(!ids.includes("kind"), "the kind is the tab, not a field")
    }
    const fields = (kind: (typeof MASTER_DATA_KINDS)[number]) => masterDataSchema(kind).sections.flatMap((section) => section.fields.map((field) => field.id))
    assert.deepEqual(fields("waste-fraction"), ["name", "key", "wasteCode", "hazardous", "treatment", "densityKgPerCubicMetre"])
    assert.deepEqual(fields("container-type"), ["name", "volumeLitres", "serviceSeconds"])
    assert.deepEqual(fields("service-frequency"), ["name", "projectId", "description", "collectionsPerWeek", "weeksBetween", "daysBetween"])
    assert.deepEqual(fields("vehicle-type"), ["name", "key", "description", "containerTypeIds"])
    assert.deepEqual(masterDataEditSchema("vehicle-type").sections.map((section) => section.id), ["identity"])
    assert.deepEqual(masterDataEditSchema("waste-fraction").sections.map((section) => section.id), ["identity"])
    const projectField = masterDataSchema("service-frequency").sections.flatMap((section) => section.fields).find((field) => field.id === "projectId")
    assert.deepEqual(projectField?.relation, { workspaceId: "configure", moduleId: "organization" })
    const typesField = masterDataSchema("vehicle-type").sections.flatMap((section) => section.fields).find((field) => field.id === "containerTypeIds")
    assert.equal(typesField?.type, "multiselect")
    assert.deepEqual(typesField?.relation, MASTER_DATA_MODULE)
  })

  test("the edit form holds the key and the project read-only, since neither moves on the wire", () => {
    const edit = masterDataEditSchema("vehicle-type")
    assert.equal(edit.submitLabel, "Save vehicle type")
    assert.equal(edit.title, "Edit vehicle type")
    const key = edit.sections.flatMap((section) => section.fields).find((field) => field.id === "key")
    assert.equal(key?.readOnly, true)
    const project = masterDataEditSchema("service-frequency").sections.flatMap((section) => section.fields).find((field) => field.id === "projectId")
    assert.equal(project?.readOnly, true)
    assert.equal(masterDataSchema("vehicle-type").sections.flatMap((section) => section.fields).find((field) => field.id === "key")?.readOnly, undefined)
  })
})

describe("the records the pane writes", () => {
  test("a created row is minted under its kind's prefix, in force, its facts from the form", () => {
    const record = createMasterDataRecord("service-frequency", { name: "Every 3 weeks", projectId: "project-copenhagen", collectionsPerWeek: "1", weeksBetween: "3" }, write)
    assert.equal(record.id, "frequency-1700000000000")
    assert.equal(record.name, "Every 3 weeks")
    assert.equal(record.status, "Effective")
    assert.equal(record.recordKind, "Service frequency")
    assert.equal(record.context, "Service frequency · Copenhagen Central")
    assert.equal(record.facts.Kind, "Service frequency")
    assert.equal(record.facts.Project, "Copenhagen Central")
    assert.equal(record.facts.Cadence, "Every 3 weeks")
    assert.equal(record.value, "Every 3 weeks")
    assert.deepEqual(record.projectIds, ["project-copenhagen"])
    assert.deepEqual(record.submittedValues, { kind: "service-frequency", name: "Every 3 weeks", projectId: "project-copenhagen", collectionsPerWeek: "1", weeksBetween: "3" })
    assert.equal(masterDataKindOf(record), "service-frequency")
    const type = createMasterDataRecord("vehicle-type", { name: "Side loader", key: "side-loader", containerTypeIds: "container-type-1" }, write)
    assert.equal(type.id, "vehicle-type-1700000000000")
    assert.equal(type.facts["Container types"], "Two-wheel bin · 240 L")
    assert.equal(type.value, "1 container type")
    assert.deepEqual(type.projectIds, [], "the company's: every scope shows it")
  })

  test("an edited row keeps its identity and takes the form's values, a cleared field dropping its fact", () => {
    const record = createMasterDataRecord("container-type", { name: "Skip", volumeLitres: "8000" }, write)
    assert.equal(record.facts.Volume, "8,000 L")
    const edited = updateMasterDataRecord(record, { name: "Open skip", volumeLitres: "" }, lookups)
    assert.equal(edited.id, record.id)
    assert.equal(edited.name, "Open skip")
    assert.equal(edited.facts.Volume, undefined)
    assert.equal(edited.context, "Container type · volume not recorded")
    assert.deepEqual(edited.submittedValues, { kind: "container-type", name: "Open skip" })
    assert.deepEqual(masterDataFormValues(edited), { name: "Open skip" })
    assert.deepEqual(masterDataFormValues(record), { name: "Skip", volumeLitres: "8000" })
  })
})

describe("a fraction's density and a container type's seconds at the kerb (O10 of #290)", () => {
  test("are whole numbers within the domain's bounds, blank for none, shown as facts", () => {
    const glass = createMasterDataRecord("waste-fraction", { name: "Glass", key: "glass", densityKgPerCubicMetre: "300" }, write)
    assert.deepEqual([glass.facts.Density, glass.submittedValues?.densityKgPerCubicMetre], ["300 kg/m³", "300"])
    const bin = createMasterDataRecord("container-type", { name: "Two-wheel bin", volumeLitres: "240", serviceSeconds: "30" }, write)
    assert.deepEqual([bin.facts["Service time"], bin.submittedValues?.serviceSeconds], ["30 s", "30"])
    assert.equal(createMasterDataRecord("waste-fraction", { name: "Mixed", key: "mixed" }, write).facts.Density, undefined, "nobody has set one")
    for (const density of ["0", "2001", "12.5", "heavy"]) assert.deepEqual(masterDataFieldErrors("waste-fraction", { name: "Glass", key: "glass", densityKgPerCubicMetre: density }), { densityKgPerCubicMetre: DENSITY_REFUSAL }, density)
    for (const seconds of ["0", "3601"]) assert.deepEqual(masterDataFieldErrors("container-type", { name: "Bin", serviceSeconds: seconds }), { serviceSeconds: SERVICE_SECONDS_REFUSAL }, seconds)
    assert.deepEqual(masterDataFieldErrors("waste-fraction", { name: "Glass", key: "glass", densityKgPerCubicMetre: "2000" }), {})
  })

  test("the form says the seeded figures are typical, for the company to set its own", () => {
    const field = (kind: "waste-fraction" | "container-type", id: string) => masterDataSchema(kind).sections.flatMap((section) => section.fields).find((candidate) => candidate.id === id)
    assert.match(field("waste-fraction", "densityKgPerCubicMetre")?.description ?? "", /^Typical figures are seeded; set your own\./)
    assert.match(field("container-type", "serviceSeconds")?.description ?? "", /^Typical figures are seeded; set your own\./)
    assert.deepEqual([field("waste-fraction", "densityKgPerCubicMetre")?.max, field("container-type", "serviceSeconds")?.max], [2000, 3600])
  })
})

describe("a waste fraction's treatment (M13 of #293)", () => {
  test("is picked from the domain's four or left not recorded, shown as a fact, and kept out of the typed values while none", () => {
    const record = createMasterDataRecord("waste-fraction", { name: "Glass", key: "glass", treatment: "recycling" }, write)
    assert.equal(record.facts.Treatment, "Recycling")
    assert.equal(record.submittedValues?.treatment, "recycling")
    const none = createMasterDataRecord("waste-fraction", { name: "Mixed", key: "mixed", treatment: NO_TREATMENT }, write)
    assert.equal(none.facts.Treatment, undefined)
    assert.deepEqual(none.submittedValues, { kind: "waste-fraction", name: "Mixed", key: "mixed" }, "none is no value")
    assert.equal(updateMasterDataRecord(record, { treatment: "energy-recovery" }, lookups).facts.Treatment, "Energy recovery")
    assert.equal(updateMasterDataRecord(record, { treatment: NO_TREATMENT }, lookups).facts.Treatment, undefined)
    assert.equal(createMasterDataRecord("waste-fraction", { name: "Odd", key: "odd", treatment: "composting" }, write).facts.Treatment, undefined, "a value not the domain's is none")
  })

  test("the form offers not recorded first, then the domain's four in its order", () => {
    const field = masterDataSchema("waste-fraction").sections.flatMap((section) => section.fields).find((candidate) => candidate.id === "treatment")
    assert.deepEqual(field?.options?.map((option) => option.value), [NO_TREATMENT, ...WASTE_TREATMENTS])
    assert.equal(field?.defaultValue, NO_TREATMENT)
    assert.deepEqual(Object.keys(TREATMENT_LABELS), [...WASTE_TREATMENTS])
  })
})

describe("a waste fraction's waste code (#291 slice 29)", () => {
  test("is typed as the list prints it, kept compact, shown as a fact, and dropped when the field is cleared", () => {
    const record = createMasterDataRecord("waste-fraction", { name: "Residual", key: "residual", wasteCode: "20 03 01" }, write)
    assert.equal(record.facts["Waste code"], "200301")
    assert.equal(record.submittedValues?.wasteCode, "20 03 01", "the form's own text, as every field keeps it")
    assert.equal(createMasterDataRecord("waste-fraction", { name: "Mixed", key: "mixed" }, write).facts["Waste code"], undefined)
    const cleared = updateMasterDataRecord(record, { wasteCode: "" }, lookups)
    assert.equal(cleared.facts["Waste code"], undefined)
    assert.deepEqual(cleared.submittedValues, { kind: "waste-fraction", name: "Residual", key: "residual" })
    const recoded = updateMasterDataRecord(record, { wasteCode: "20 01 21*" }, lookups)
    assert.equal(recoded.facts["Waste code"], "200121*")
  })

  test("is held inline to the domain's shape, and a blank one is none", () => {
    assert.deepEqual(masterDataFieldErrors("waste-fraction", { name: "Residual", key: "residual", wasteCode: "2003" }), { wasteCode: WASTE_CODE_REFUSAL })
    assert.deepEqual(masterDataFieldErrors("waste-fraction", { name: "Residual", key: "residual", wasteCode: "21 01 01" }), { wasteCode: WASTE_CODE_REFUSAL }, "chapter 21 is not in the list")
    assert.deepEqual(masterDataFieldErrors("waste-fraction", { name: "Residual", key: "residual", wasteCode: " 20 03 01 " }), {})
    assert.deepEqual(masterDataFieldErrors("waste-fraction", { name: "Residual", key: "residual", wasteCode: "" }), {})
    assert.equal(WASTE_CODE_REFUSAL, "A waste code is six digits of the European List of Waste, such as 200301, chapter 01 to 20, with an asterisk after a hazardous entry's")
  })
})

describe("a cadence", () => {
  test("reads the way the contract explains the three numbers", () => {
    assert.equal(cadenceLabel({ collectionsPerWeek: null, weeksBetween: null, daysBetween: null }), "On demand")
    assert.equal(cadenceLabel({ collectionsPerWeek: 1, weeksBetween: 1, daysBetween: null }), "Every week")
    assert.equal(cadenceLabel({ collectionsPerWeek: 1, weeksBetween: 2, daysBetween: null }), "Every 2 weeks")
    assert.equal(cadenceLabel({ collectionsPerWeek: 1, weeksBetween: null, daysBetween: null }), "Once a month")
    assert.equal(cadenceLabel({ collectionsPerWeek: 2, weeksBetween: null, daysBetween: 3 }), "2 collections a week, every 3 days")
    assert.equal(cadenceLabel({ collectionsPerWeek: 3, weeksBetween: null, daysBetween: null }), "3 collections a week")
    assert.equal(cadenceLabel({ collectionsPerWeek: 2, weeksBetween: 1, daysBetween: null }), "2 collections a week", "a rate above one keeps its rate beside the interval")
    assert.equal(cadenceLabel({ collectionsPerWeek: 3, weeksBetween: 2, daysBetween: null }), "3 collections every 2 weeks")
  })
})

describe("the rules a form is held to, inline", () => {
  test("say what the adapter would refuse, by field, in the same words", () => {
    assert.deepEqual(masterDataFieldErrors("waste-fraction", { name: "", key: "Hard Plastic" }), { name: "A waste fraction needs a name", key: "A key is a lowercase slug of letters, digits and single hyphens, such as hard-plastic" })
    assert.deepEqual(masterDataFieldErrors("waste-fraction", { name: "Hard plastic", key: "hard-plastic" }), {})
    assert.deepEqual(masterDataFieldErrors("container-type", { name: "Skip", volumeLitres: "2.5" }), { volumeLitres: "A volume is a whole number of litres" })
    assert.deepEqual(masterDataFieldErrors("container-type", { name: "Skip", volumeLitres: "240.0" }), {}, "a whole number a number input spells with a decimal point is whole")
    assert.deepEqual(masterDataFieldErrors("service-frequency", { name: "Weekly", projectId: "project-copenhagen", weeksBetween: "2" }), { collectionsPerWeek: "Give Collections per week with at most one of Weeks between and Days between, or leave all three blank for on demand" }, "the cadence rule names the form's labels, never the wire's members (#749)")
    assert.deepEqual(masterDataFieldErrors("service-frequency", { name: "Weekly", projectId: "", weeksBetween: "1.5" }), { projectId: "Pick a project", weeksBetween: "Weeks between is a whole number, 1 or more" }, "a count that is no count is named before the cadence is judged")
    assert.deepEqual(masterDataFieldErrors("vehicle-type", { name: "Side loader", key: "side-loader" }), {})
  })

  test("a whole volume spelled with a decimal point is stored as the form spelled it and shown as the number", () => {
    const record = createMasterDataRecord("container-type", { name: "Skip", volumeLitres: "240.0" }, write)
    assert.equal(record.facts.Volume, "240 L")
    assert.equal(record.submittedValues?.volumeLitres, "240.0")
  })
})

describe("a master data row's link", () => {
  test("lands on the pane for a row of a kind", () => {
    assert.equal(workspaceHref({ workspaceId: "configure", moduleId: "master" }, "fraction-01"), "/settings?pane=master-data&record=fraction-01")
    assert.equal(workspaceHref({ workspaceId: "configure", moduleId: "master" }), "/settings?pane=master-data")
  })
})

describe("a master-data form's relation fields", () => {
  const relations = {
    projects: [{ id: "project-1", name: "Copenhagen Central" }],
    containerTypes: [{ id: "container-type-1", name: "Two-wheel bin · 240 L" }],
    wasteFractions: [{ id: "waste-fraction-1", name: "Cardboard" }, { id: "waste-fraction-2", name: "Plastic" }],
  }

  test("a grade's Sorted from offers the waste fractions, as a contaminant code's fractions do", () => {
    const sortedFrom = masterDataSchema("commodity-grade").sections.flatMap((section) => section.fields).find((field) => field.id === "wasteFractionId")
    assert.ok(sortedFrom)
    const fractions = [{ value: "waste-fraction-1", label: "Cardboard" }, { value: "waste-fraction-2", label: "Plastic" }]
    assert.deepEqual(masterDataRelationOptions(sortedFrom, relations), fractions)
    assert.deepEqual(masterDataRelationOptions({ id: "wasteFractionIds" }, relations), fractions)
  })

  test("the projects and container types are offered by name; any other field keeps its own options", () => {
    assert.deepEqual(masterDataRelationOptions({ id: "projectId" }, relations), [{ value: "project-1", label: "Copenhagen Central" }])
    assert.deepEqual(masterDataRelationOptions({ id: "containerTypeIds" }, relations), [{ value: "container-type-1", label: "Two-wheel bin · 240 L" }])
    assert.deepEqual(masterDataRelationOptions({ id: "status", options: [{ value: "active", label: "Active" }] }, relations), [{ value: "active", label: "Active" }])
  })
})
