import type { APIRequestContext } from "@playwright/test"

import { madeByTheSuite } from "./env"
import { expect, test as teardown } from "./fixtures"
import { listAll } from "./tester"

// Puts the suite's route schemes away once every spec has run (#702). The
// suite writes into the seeded Kystbyen tenant: on CI a disposable database,
// but on a developer's stack the demo tenant itself, where each run left its
// `E2E …` schemes validated and planning. Their routes filled the office's
// and the Service Provider's lists, and the public calendar listed a
// fraction once for every scheme serving an address. Each is archived
// through the API, as the office would archive it (O21 of #290): its
// period cut from tomorrow — a scheme not started by then back to draft —
// Plan Ahead off, and its planned routes from that day cancelled; nothing is
// erased, a dispatched or running route is left for the office, and no
// seeded scheme is touched. A scheme an earlier run left is put away too.

type Scheme = { id: string; name: string; archivedAt: string | null }

const standing = async (api: APIRequestContext) =>
  (await listAll<Scheme>(api, "/route-schemes")).filter((scheme) => madeByTheSuite(scheme.name) && scheme.archivedAt === null)

teardown("the route schemes the suite made are archived, so the tenant plans and publishes only its own", async ({ api }) => {
  for (const scheme of await standing(api)) {
    const response = await api.post(`/route-schemes/${scheme.id}/archive`, { data: {} })
    // 409: archived meanwhile, which is what was asked.
    expect([200, 409], `${scheme.name} archived`).toContain(response.status())
  }
  expect((await standing(api)).map((scheme) => scheme.name)).toEqual([])
})
