// Where a person goes on the Pilot (Issue #150): the landing `/me` decides,
// the sign-in gate in front of every page but /login, where it sends an
// unsigned visitor, and the return to where they were going.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { SYSTEM_ROLES, type SystemRoleKey } from "@waste/domain/access/system-roles"

import type { Grants } from "@/lib/modules/grants"
import { navItems } from "@/lib/data/sidebar"
import { afterSignIn, carriesNext, gateOf, landingOf, landingRedirectOf, returnPath, signInTarget, viewsNavItem, type GateState } from "../landing"

const NORDREN = { id: "01a0d2a4-a280-7003-8000-000000000001", legalName: "NordRen ApS" }
const DRIVER = { driver: { id: "01a0d2a4-a280-7019-8000-000000000001" }, serviceProvider: null }
const OFFICE = { driver: null, serviceProvider: null }
const PROVIDER = { driver: null, serviceProvider: NORDREN }
/** A provider's own driver with a login: a driver profile and a Service Provider Access both. */
const PROVIDERS_DRIVER = { driver: { id: "01a0d2a4-a280-7019-8000-000000000002" }, serviceProvider: NORDREN }

describe("the landing", () => {
  test("a driver lands on the driver's app, a Service Provider's account on its workspace, everyone else on operations", () => {
    assert.equal(landingOf(DRIVER), "/driver")
    assert.equal(landingOf(PROVIDER), "/service-provider-workspace")
    assert.equal(landingOf(OFFICE), "/operate")
  })

  test("a Site attendant lands on the check-in, after a driver and a provider; any other role's key on operations", () => {
    const attendant = { role: { key: "site-attendant" } }
    assert.equal(landingOf({ ...OFFICE, ...attendant }), "/check-in")
    assert.equal(landingOf({ ...DRIVER, ...attendant }), "/driver")
    assert.equal(landingOf({ ...PROVIDER, ...attendant }), "/service-provider-workspace")
    assert.equal(landingOf({ ...OFFICE, role: { key: "dispatcher" } }), "/operate")
    assert.equal(landingOf({ ...OFFICE, role: { key: null } }), "/operate")
    assert.equal(afterSignIn({ ...OFFICE, ...attendant }, null), "/check-in")
  })

  test("an office account lands where its role views something: on operations where it views anything there, else on the sidebar's first page it views, the Dashboard only when it views no other", () => {
    const seeded = (key: SystemRoleKey) => ({ ...OFFICE, role: { key, grants: SYSTEM_ROLES.find((role) => role.key === key)?.grants ?? [] } })
    // The Route Planner views nothing of operations nor of the Dashboard: the planning it works in is the first page it views.
    assert.equal(landingOf(seeded("route-planner")), "/plan")
    // The Fleet Manager views operations; the Dashboard's Performance it views too is not where it starts.
    assert.equal(landingOf(seeded("fleet-manager")), "/operate")
    assert.equal(landingOf(seeded("dispatcher")), "/operate")
    assert.equal(landingOf(seeded("company-administrator")), "/operate")
    const custom = (grants: Grants) => ({ ...OFFICE, role: { key: null, grants } })
    assert.equal(landingOf(custom([{ moduleKey: "fleet.vehicles", actions: ["view"] }])), "/fleet")
    assert.equal(landingOf(custom([{ moduleKey: "improve.performance", actions: ["view"] }, { moduleKey: "fleet.vehicles", actions: ["view"] }])), "/fleet")
    assert.equal(landingOf(custom([{ moduleKey: "improve.performance", actions: ["view"] }])), "/performance")
    // The Driver App is no module of the operations page, nor are Improve's Imports the Dashboard's page: Performance alone is.
    assert.equal(landingOf(custom([{ moduleKey: "operate.driver-app", actions: ["view"] }, { moduleKey: "improve.imports", actions: ["view"] }, { moduleKey: "plan.map-planning", actions: ["view"] }])), "/plan")
    assert.equal(landingOf(custom([{ moduleKey: "improve.imports", actions: ["view"] }])), "/operate", "a role that views the Imports alone views no page")
  })

  test("an office account whose role views nothing anywhere lands on operations, which says so", () => {
    assert.equal(landingOf({ ...OFFICE, role: { key: null, grants: [] } }), "/operate")
    assert.equal(landingOf({ ...OFFICE, role: { key: null, grants: [{ moduleKey: "configure.access", actions: ["view"] }] } }), "/operate")
  })

  test("an account of the Driver role lands on the driver's app before a Driver names its Login, where the app says why; a provider's comes to its workspace first", () => {
    const driverRole = { role: { key: "driver", grants: SYSTEM_ROLES.find((role) => role.key === "driver")?.grants ?? [] } }
    assert.equal(landingOf({ ...OFFICE, ...driverRole }), "/driver")
    assert.equal(landingOf({ ...DRIVER, ...driverRole }), "/driver")
    assert.equal(landingOf({ ...PROVIDER, ...driverRole }), "/service-provider-workspace")
  })

  test("a provider's driver is a driver first: the phone is where the work is", () => {
    assert.equal(landingOf(PROVIDERS_DRIVER), "/driver")
  })

  test("an API from before Me.driver or Me.serviceProvider, which sends no such member at all, lands everyone on operations", () => {
    // The web can reach the Pilot before the API that answers `driver` is released.
    assert.equal(landingOf({} as typeof OFFICE), "/operate")
    assert.equal(landingOf({ driver: null } as typeof OFFICE), "/operate")
  })

  test("sign-in returns the person to where they were going, and lands them by /me when they were going nowhere of ours", () => {
    assert.equal(afterSignIn(OFFICE, "/routes?module=routes&record=r-1"), "/routes?module=routes&record=r-1")
    assert.equal(afterSignIn(DRIVER, "/operate"), "/operate", "a place asked for wins over the landing")
    assert.equal(afterSignIn(DRIVER, null), "/driver")
    assert.equal(afterSignIn(PROVIDER, null), "/service-provider-workspace")
    assert.equal(afterSignIn(PROVIDER, "/service-provider-workspace/routes"), "/service-provider-workspace/routes")
    assert.equal(afterSignIn(OFFICE, "https://elsewhere.example/operate"), "/operate")
  })
})

describe("returnPath", () => {
  test("is a path of this application, its query kept", () => {
    assert.equal(returnPath("/operate"), "/operate")
    assert.equal(returnPath("/customers?module=properties&record=p%201"), "/customers?module=properties&record=p%201")
  })

  test("is never another origin, however it is spelled", () => {
    for (const next of ["https://elsewhere.example/operate", "//elsewhere.example/operate", "/\\elsewhere.example", "\\\\elsewhere.example", "javascript:alert(1)", "operate"]) {
      assert.equal(returnPath(next), null, next)
    }
  })

  test("is never another origin once the parser has removed dot segments either", () => {
    // Each of these parses to the protocol-relative `//elsewhere.example/…`,
    // which a navigation would follow off-site.
    for (const next of ["/.//elsewhere.example/phish", "/..//elsewhere.example", "/%2e//elsewhere.example", "/%2E%2E//elsewhere.example", "/.\\/elsewhere.example", "/a/..//elsewhere.example"]) {
      assert.equal(returnPath(next), null, next)
      assert.equal(afterSignIn(OFFICE, next), "/operate", next)
    }
  })

  test("is never the sign-in page itself, nor the root, which is the landing already", () => {
    assert.equal(returnPath("/login"), null)
    assert.equal(returnPath("/login/"), null, "the trailing slash Next redirects away")
    assert.equal(returnPath("/login?next=%2Foperate"), null)
    assert.equal(returnPath("/"), null)
    assert.equal(returnPath(""), null)
    assert.equal(returnPath(null), null)
  })
})

describe("the sign-in gate", () => {
  const pilot = (state: Partial<GateState>): GateState => ({ configured: true, hydrated: true, signedIn: false, ...state })

  test("lets every page through when the adapter is off: fixture mode is as it was", () => {
    assert.equal(gateOf({ configured: false, hydrated: false, signedIn: false }, "/operate"), "show")
    assert.equal(gateOf({ configured: false, hydrated: true, signedIn: false }, "/operate"), "show")
  })

  test("on the Pilot, shows a page to a session, waits while the browser's session is unread, and sends an unsigned visitor to sign in", () => {
    assert.equal(gateOf(pilot({ signedIn: true }), "/operate"), "show")
    assert.equal(gateOf(pilot({ hydrated: false }), "/operate"), "wait")
    assert.equal(gateOf(pilot({}), "/operate"), "sign-in")
    assert.equal(gateOf(pilot({}), "/"), "sign-in")
  })

  test("never stands in front of a published project's public pages, which are anyone's (ADR-0010), and no page merely named like one", () => {
    assert.equal(gateOf(pilot({}), "/p/kystbyen/drop-off"), "show")
    assert.equal(gateOf(pilot({ hydrated: false }), "/p/kystbyen/drop-off"), "show")
    assert.equal(gateOf(pilot({}), "/portal"), "sign-in", "the citizen portal is a signed-in surface")
    assert.equal(gateOf(pilot({}), "/p"), "sign-in")
  })

  test("never stands in front of /login", () => {
    assert.equal(gateOf(pilot({}), "/login"), "show")
    assert.equal(gateOf(pilot({ hydrated: false }), "/login"), "show")
  })

  test("sends an unsigned visitor to /login carrying where they were going, and returns them there", () => {
    const target = signInTarget(null, "/operate?module=tickets")
    assert.equal(target, "/login?next=%2Foperate%3Fmodule%3Dtickets")
    const next = new URL(target, "https://waste.example").searchParams.get("next")
    assert.equal(afterSignIn(OFFICE, next), "/operate?module=tickets")
    assert.equal(signInTarget({ reason: "expired" }, "/fleet"), "/login?next=%2Ffleet", "a session nobody could refresh is a visitor who was on their way somewhere")
    assert.equal(signInTarget(null, "/"), "/login", "the root is the landing already")
  })

  test("after a sign-out or a refused account, sends to /login alone, so the next person lands by their own /me", () => {
    assert.equal(signInTarget({ reason: "signed-out" }, "/operate"), "/login")
    assert.equal(signInTarget({ reason: "refused", detail: "This account is deactivated", by: "auth" }, "/operate"), "/login")
  })

  test("only a visitor on the way somewhere carries next: /login drops the one in its address when a session ends there", () => {
    assert.equal(carriesNext(null), true)
    assert.equal(carriesNext({ reason: "expired" }), true)
    assert.equal(carriesNext({ reason: "signed-out" }), false)
    assert.equal(carriesNext({ reason: "refused", detail: "No active account in this company is bound to this login", by: "api" }), false)
  })
})

describe("the sidebar's pages", () => {
  const shown = (grants: Parameters<typeof viewsNavItem>[0]) => navItems.filter(viewsNavItem(grants)).map((item) => item.href)
  const seeded = (key: SystemRoleKey) => SYSTEM_ROLES.find((role) => role.key === key)?.grants ?? []

  test("are every page where nothing holds the account back: fixture mode's office, or while /me is unread", () => {
    assert.deepEqual(shown(null), navItems.map((item) => item.href))
  })

  test("are only those a role views anything on, by the landing's own reading", () => {
    assert.deepEqual(shown(seeded("company-administrator")), navItems.map((item) => item.href))
    assert.deepEqual(shown(seeded("dispatcher")), ["/performance", "/tickets", "/route-studio", "/fleet", "/customers"])
    assert.deepEqual(shown([{ moduleKey: "fleet.vehicles", actions: ["view"] }]), ["/fleet"])
    // The Driver App is no office page, so the Driver role is offered none.
    assert.deepEqual(shown(seeded("driver")), [])
    assert.deepEqual(shown([]), [])
  })

  test("the landing is always among them where it is not operations' own refusal", () => {
    for (const role of SYSTEM_ROLES) {
      const landing = landingOf({ ...OFFICE, role: { key: null, grants: role.grants } })
      const pages = navItems.filter(viewsNavItem(role.grants))
      assert.ok(pages.length === 0 ? landing === "/operate" : pages.some((item) => item.paths.includes(landing)), `${role.key} lands on ${landing}, one of ${pages.map((item) => item.href).join(", ")}`)
    }
  })
})

describe("a Service Provider's account on a page not its own (#704)", () => {
  test("is sent to its workspace from any office page", () => {
    for (const page of ["/operate", "/performance", "/customers", "/route-studio", "/plan", "/commercial", "/driver"]) {
      assert.equal(landingRedirectOf(PROVIDER, page), "/service-provider-workspace", page)
    }
  })

  test("stays on its workspace, its settings, /login and the public pages", () => {
    for (const page of ["/service-provider-workspace", "/service-provider-workspace/team", "/settings", "/login", "/p/kystbyen/calendar"]) {
      assert.equal(landingRedirectOf(PROVIDER, page), null, page)
    }
    assert.equal(landingRedirectOf(PROVIDER, "/service-provider-workspace-x"), "/service-provider-workspace", "a page merely named like it is not its own")
  })

  test("never moves the office, a provider's driver, or anyone before /me has answered", () => {
    assert.equal(landingRedirectOf(OFFICE, "/operate"), null)
    assert.equal(landingRedirectOf(PROVIDERS_DRIVER, "/driver"), null)
    assert.equal(landingRedirectOf(null, "/operate"), null)
  })
})

describe("an account that lands on the Driver App, on a page not its own (#710)", () => {
  const DRIVER_ROLE_ACCOUNT = { ...OFFICE, role: { key: "driver" as const, grants: SYSTEM_ROLES.find((role) => role.key === "driver")?.grants ?? [] } }
  const OFFICE_PAGES = ["/operate", "/performance", "/customers", "/routes", "/route-studio", "/plan", "/commercial", "/settings", "/templates", "/service-provider-workspace"]

  test("is sent to the Driver App from any office page: a driver, and an account of the Driver role before a Driver names its Login", () => {
    for (const account of [DRIVER, DRIVER_ROLE_ACCOUNT]) {
      for (const page of OFFICE_PAGES) assert.equal(landingRedirectOf(account, page), "/driver", page)
    }
  })

  test("stays on the Driver App, /login and the public pages", () => {
    for (const account of [DRIVER, DRIVER_ROLE_ACCOUNT]) {
      for (const page of ["/driver", "/driver/routes/route-1", "/login", "/p/kystbyen/calendar"]) assert.equal(landingRedirectOf(account, page), null, page)
    }
    assert.equal(landingRedirectOf(DRIVER, "/driver-x"), "/driver", "a page merely named like it is not its own")
  })

  test("a provider's driver is a driver first, and keeps its provider's workspace", () => {
    assert.equal(landingRedirectOf(PROVIDERS_DRIVER, "/customers"), "/driver")
    assert.equal(landingRedirectOf(PROVIDERS_DRIVER, "/service-provider-workspace"), null)
  })

  test("never moves an office role", () => {
    for (const key of ["company-administrator", "dispatcher", "route-planner"] as const) {
      const account = { ...OFFICE, role: { key, grants: SYSTEM_ROLES.find((role) => role.key === key)?.grants ?? [] } }
      assert.equal(landingRedirectOf(account, "/routes"), null, key)
    }
  })
})
