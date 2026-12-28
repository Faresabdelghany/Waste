import { readFile } from "node:fs/promises"

import type { APIRequestContext, Page } from "@playwright/test"

import { expect, test } from "./fixtures"
import { uniqueName } from "./env"
import { listAll, projectNamed, TESTER_PROJECT } from "./tester"

// Improve › Imports on the API (#291 slice 12, row 20.1). A properties file
// is read in the browser, previewed — nothing written — and committed: its
// new properties are the API's, its refused row is recorded with the API's
// sentence and read back from the run beside it. The same file
// imported again finds them unchanged, and a containers file places its
// container at a property. The template downloads as the kind's header row.

type Property = { id: string; address: string }
type Container = { id: string; label: string }
type Placement = { propertyId: string; wasteFractionId: string; serviceFrequencyId: string | null; validFrom: string; validTo: string | null }
type Named = { id: string; name: string }
type AuditEvent = { action: string; reason: string | null }
type ImportRun = { id: string; kind: string; fileName: string; counts: { created: number; updated: number; unchanged: number; refused: number }; status: string }

/** A record's history, newest first, as the audit log answers it. */
async function historyOf(api: APIRequestContext, table: string, rowId: string): Promise<AuditEvent[]> {
  const response = await api.get("/audit-events", { params: { table, rowId } })
  expect(response.status(), await response.text()).toBe(200)
  return ((await response.json()) as { items: AuditEvent[] }).items
}

async function chooseFile(page: Page, name: string, lines: string[]) {
  await page.getByTestId("import-file").setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(`${lines.join("\r\n")}\r\n`, "utf8") })
  await expect(page.getByTestId("import-file-reading")).toContainText(name)
}

async function choose(page: Page, label: string, option: string) {
  await page.getByLabel(label, { exact: true }).click()
  await page.getByRole("option", { name: option, exact: true }).click()
}

const outcomesOf = (page: Page, table: string) => page.getByTestId(table).getByTestId("import-result-row").locator("td:nth-child(2)")

test("a properties file is previewed without a write, committed into its project, its refused row read back from the run, and the same file again finds it unchanged", async ({ page, api }) => {
  const project = await projectNamed(api, TESTER_PROJECT)
  const fileName = `${uniqueName("e2e properties").replace(/\s+/g, "-")}.csv`
  const [first, second] = [uniqueName("Importvej"), uniqueName("Importgade")].map((street) => ({ name: street, address: `${street} 7, 2100 København Ø` }))

  await page.goto("/improve/imports")
  await expect(page.getByTestId("imports-on-api")).toBeVisible()
  await choose(page, "What the file holds", "Properties")
  await choose(page, "Project", project.name)

  const download = page.waitForEvent("download")
  await page.getByTestId("import-template").click()
  const template = await readFile(await (await download).path(), "utf8")
  expect(template.startsWith("\ufeff"), "the byte-order mark a spreadsheet reads UTF-8 by").toBe(true)
  expect(template.slice(1).split(/\r\n/)[0]).toBe("address,name,kind,registry id,notes,status")

  // The semicolon a Danish spreadsheet writes, since an address holds a comma.
  const lines = [
    "Address;Name;Kind;Shoe size",
    `${first.address};${first.name};residential;44`,
    `${second.address};${second.name};commercial;42`,
    `${uniqueName("No kind at all")};No kind at all;;`,
  ]
  await chooseFile(page, fileName, lines)
  await expect(page.getByTestId("import-file-reading")).toContainText("Not read: Shoe size")

  await page.getByTestId("import-preview").click()
  await expect(page.getByTestId("import-preview-card")).toContainText("2 new, 0 changed, 0 unchanged, 1 refused. Nothing has been written.")
  await expect(outcomesOf(page, "import-preview-rows")).toHaveText(["New", "New", "Refused"])
  await expect(page.getByTestId("import-preview-rows")).toContainText("kind: give it on every row")
  const held = async () => (await listAll<Property>(api, "/properties", { projectId: project.id })).filter((property) => [first.address, second.address].includes(property.address))
  expect(await held(), "a preview writes nothing").toEqual([])

  // The office's own reason, which every record the import writes keeps in its history.
  await page.getByTestId("import-reason").fill("Moving from the old register")
  await page.getByTestId("import-commit").click()
  await expect(page.getByTestId("import-result-card")).toContainText("Imported")
  await expect(page.getByTestId("import-result-card")).toContainText("3 of 3 rows: 2 new, 0 changed, 0 unchanged, 1 refused")

  const written = await held()
  expect(written).toHaveLength(2)
  for (const property of written) expect((await historyOf(api, "property", property.id)).map((event) => [event.action, event.reason])).toEqual([["insert", "Moving from the old register"]])

  // The run is the API's record of the commit, newest first.
  const runs = await api.get("/imports", { params: { kind: "properties", limit: 5 } })
  expect(runs.status()).toBe(200)
  const [run] = ((await runs.json()) as { items: ImportRun[] }).items
  expect([run?.fileName, run?.status, run?.counts]).toEqual([fileName, "completed", { created: 2, updated: 0, unchanged: 0, refused: 1 }])

  const listed = page.getByTestId("import-runs").getByTestId("import-run").filter({ hasText: fileName })
  await expect(listed).toContainText("2 new 0 changed 0 unchanged 1 refused")
  await listed.getByRole("button", { name: "Refusals" }).click()
  await expect(page.getByTestId("import-refusal")).toHaveCount(1)
  await expect(page.getByTestId("import-refusal")).toContainText("kind: give it on every row")
  await page.keyboard.press("Escape")
  await expect(page.getByTestId("import-refusal")).toHaveCount(0)

  // The first row again, its address spelled as a person might: matched, and nothing to change.
  await chooseFile(page, fileName, [lines[0], lines[1].replace(first.address, `  ${first.address.toUpperCase()} `)])
  await page.getByTestId("import-preview").click()
  await expect(outcomesOf(page, "import-preview-rows")).toHaveText(["Unchanged"])
})

test("a containers file places its container at a property with its waste fraction and service frequency, and the same file again finds it unchanged", async ({ page, api }) => {
  const project = await projectNamed(api, TESTER_PROJECT)
  const [types, fractions, frequencies] = await Promise.all([
    listAll<Named>(api, "/container-types"),
    listAll<Named & { key: string }>(api, "/waste-fractions"),
    listAll<Named>(api, "/service-frequencies", { projectId: project.id }),
  ])
  const residual = fractions.find((fraction) => fraction.key === "residual")
  const [type, frequency] = [types[0], frequencies[0]]
  if (type === undefined || residual === undefined || frequency === undefined) throw new Error("the seed holds a container type, the residual fraction and a service frequency of the project")
  const placed = await api.post("/properties", { data: { projectId: project.id, name: uniqueName("E2E Import house"), address: `${uniqueName("Beholdervej")} 3, 2100 København Ø`, kind: "residential" } })
  expect(placed.status(), await placed.text()).toBe(201)
  const property = (await placed.json()) as Property
  const label = uniqueName("E2E-IMP").replace(/\s+/g, "-")
  const fileName = `${uniqueName("e2e containers").replace(/\s+/g, "-")}.csv`
  const lines = ["label;container type;property;waste fraction;service frequency;placed from", `${label};${type.name};${property.address};${residual.key};${frequency.name};2026-10-01`]

  await page.goto("/improve/imports")
  await choose(page, "What the file holds", "Containers")
  await choose(page, "Project", project.name)
  await chooseFile(page, fileName, lines)
  await page.getByTestId("import-preview").click()
  await expect(outcomesOf(page, "import-preview-rows")).toHaveText(["New"])
  await page.getByTestId("import-commit").click()
  await expect(page.getByTestId("import-result-card")).toContainText("1 of 1 rows: 1 new")

  const container = (await listAll<Container>(api, "/containers", { projectId: project.id })).find((candidate) => candidate.label === label)
  if (container === undefined) throw new Error(`no container ${label}`)
  const placements = await listAll<Placement>(api, "/placements", { containerId: container.id })
  expect(placements.map(({ propertyId, wasteFractionId, serviceFrequencyId, validFrom, validTo }) => ({ propertyId, wasteFractionId, serviceFrequencyId, validFrom, validTo }))).toEqual([
    { propertyId: property.id, wasteFractionId: residual.id, serviceFrequencyId: frequency.id, validFrom: "2026-10-01", validTo: null },
  ])
  // No reason typed: the history says which file wrote it.
  expect((await historyOf(api, "container", container.id)).at(-1)?.reason).toBe(`CSV import ${fileName}`)

  await chooseFile(page, fileName, lines)
  await page.getByTestId("import-preview").click()
  await expect(outcomesOf(page, "import-preview-rows")).toHaveText(["Unchanged"])
})
