import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { BusinessRecord } from "../business-modules"
import { getBusinessFormSchema } from "../business-form-schemas"
import { duplicateFieldErrors, uniqueFieldsOf } from "../form-uniqueness"

const schema = getBusinessFormSchema("service-providers", "service-providers")!

const provider = (id: string, legalName: string, registrationNumber: string): BusinessRecord =>
  ({
    id,
    name: legalName,
    context: "",
    status: "Active",
    facts: { CVR: registrationNumber },
    submittedValues: { legalName, registrationNumber },
  }) as unknown as BusinessRecord

const typed = { legalName: "Jev Haulage ApS", registrationNumber: "40291199" }

describe("duplicateFieldErrors", () => {
  test("the provider form's unique fields are its legal name and registration number", () => {
    assert.deepEqual(
      uniqueFieldsOf(schema).map((field) => field.id),
      ["legalName", "registrationNumber"],
    )
  })

  test("a name or number another row holds is a duplicate, in any case and spacing", () => {
    const records = [provider("service-provider-a", " jev haulage aps ", "40291199")]
    assert.deepEqual(duplicateFieldErrors(schema, typed, records, { except: [] }), {
      legalName: "Legal company name is already used in this company.",
      registrationNumber: "Registration number is already used in this company.",
    })
  })

  test("the row this form's own write put in the store is not a duplicate of itself while its request is out (#651)", () => {
    const written = provider("service-providers-service-provider-1763560000000", typed.legalName, typed.registrationNumber)
    const others = [provider("service-provider-a", "NordRen ApS", "40291188")]
    assert.deepEqual(duplicateFieldErrors(schema, typed, [...others, written], { except: [undefined, written.id] }), {})
  })

  test("the row being edited is not its own duplicate; a field skipped is not checked", () => {
    const editing = provider("service-provider-a", typed.legalName, typed.registrationNumber)
    assert.deepEqual(duplicateFieldErrors(schema, typed, [editing], { except: [editing.id] }), {})
    const other = provider("service-provider-b", typed.legalName, "1")
    assert.deepEqual(duplicateFieldErrors(schema, typed, [other], { except: [], skip: (id) => id === "legalName" }), {})
  })
})

describe("duplicateFieldErrors on the API: only what the server would certainly refuse", () => {
  const warehouses = getBusinessFormSchema("resources", "warehouses")!
  const schemes = getBusinessFormSchema("route-studio", "schemes")!
  const warehouse = (id: string, projectId: string | undefined, code: string): BusinessRecord =>
    ({
      id,
      name: `Warehouse ${id}`,
      context: "",
      status: "Active",
      facts: {},
      ...(projectId ? { projectIds: [projectId] } : {}),
      submittedValues: { name: `Warehouse ${id}`, code },
    }) as unknown as BusinessRecord
  const typedWarehouse = { projectId: "project-cairo", name: "RES Cairo", code: "RES-WH-1" }

  test("a warehouse's code is unique inside its project: another project's is no clash, the same project's is", () => {
    const elsewhere = [warehouse("warehouse-a", "project-copenhagen", "RES-WH-1")]
    assert.deepEqual(duplicateFieldErrors(warehouses, typedWarehouse, elsewhere, { except: [], onApi: true }), {})
    const here = [warehouse("warehouse-b", "project-cairo", "res-wh-1")]
    assert.deepEqual(duplicateFieldErrors(warehouses, typedWarehouse, here, { except: [], onApi: true }), {
      code: "Warehouse code is already used in this project.",
    })
  })

  test("a row whose project is not known, or a form with no project picked, is left to the API", () => {
    const unknown = [warehouse("warehouse-c", undefined, "RES-WH-1")]
    assert.deepEqual(duplicateFieldErrors(warehouses, typedWarehouse, unknown, { except: [], onApi: true }), {})
    const here = [warehouse("warehouse-b", "project-cairo", "RES-WH-1")]
    assert.deepEqual(duplicateFieldErrors(warehouses, { ...typedWarehouse, projectId: "" }, here, { except: [], onApi: true }), {})
  })

  test("the prototype still checks a code across the whole module", () => {
    const elsewhere = [warehouse("warehouse-a", "project-copenhagen", "RES-WH-1")]
    assert.deepEqual(duplicateFieldErrors(warehouses, typedWarehouse, elsewhere, { except: [] }), {
      code: "Warehouse code is already used in this company.",
    })
  })

  test("a route scheme's name is unique only among the schemes in force at one time, so the API alone judges it", () => {
    const version = {
      id: "scheme-01",
      name: "Indre By Residual",
      context: "",
      status: "Active",
      facts: {},
      projectIds: ["project-copenhagen"],
      submittedValues: { schemeName: "Indre By Residual", projectId: "project-copenhagen" },
    } as unknown as BusinessRecord
    const typedScheme = { schemeName: "Indre By Residual", projectId: "project-copenhagen" }
    assert.deepEqual(duplicateFieldErrors(schemes, typedScheme, [version], { except: [], onApi: true }), {})
    assert.deepEqual(duplicateFieldErrors(schemes, typedScheme, [version], { except: [] }), {
      schemeName: "Route scheme name is already used in this company.",
    })
  })

  test("a provider's registration number is unique per country; its legal name is not unique at all", () => {
    const records = [provider("service-provider-a", typed.legalName, typed.registrationNumber)]
    records[0]!.submittedValues!.country = "DK"
    assert.deepEqual(duplicateFieldErrors(schema, { ...typed, country: "DK" }, records, { except: [], onApi: true }), {
      registrationNumber: "Registration number is already used in this company.",
    })
    assert.deepEqual(duplicateFieldErrors(schema, { ...typed, country: "SE" }, records, { except: [], onApi: true }), {})
  })
})
