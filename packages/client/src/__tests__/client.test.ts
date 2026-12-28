// The API client and the problem reader (Issue #81), against a scripted
// `fetch`: the token and the accept header on every request, a page walked
// to its end, a 201's `Location` handed back, a refusal thrown as the problem
// the API wrote, a network failure as a problem of status 0, and the sentence
// a person is shown.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { CHANGE_REASON_HEADER } from "@waste/domain/audit/vocabulary"
import { PAGE_LIMIT_MAX, PROBLEM_MEDIA_TYPE } from "@waste/domain/requests"

import { command, create, fileNameOf, get, getFile, listAll, listPage, patch, put, UNREACHABLE_STATUS, withQuery, type ApiClient } from "../client"
import { ApiProblem, BODY_INVALID, genericProblem, isApiProblem, isUnanswered, labelled, pathWords, problemOf, problemSentence, UNANSWERED_DETAIL } from "../problem"

type Call = { url: string; init: RequestInit }

function scripted(answers: Array<(call: Call) => Response | Promise<Response>>): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = []
  const fetchImpl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const call = { url: String(input), init }
    calls.push(call)
    const answer = answers.shift()
    if (!answer) throw new Error(`unexpected call to ${call.url}`)
    return answer(call)
  }) as typeof fetch
  return { fetch: fetchImpl, calls }
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } })

const problem = (status: number, detail: string, errors?: { path: string; message: string }[]) =>
  new Response(JSON.stringify({ type: "about:blank", title: "Refused", status, detail, ...(errors ? { errors } : {}) }), {
    status,
    headers: { "content-type": PROBLEM_MEDIA_TYPE },
  })

const clientOver = (fetchImpl: typeof fetch): ApiClient => ({ baseUrl: "http://api.test", token: "t0k3n", fetch: fetchImpl })

describe("withQuery", () => {
  test("appends the given members and leaves the undefined ones out", () => {
    assert.equal(withQuery("/projects", { limit: 200, cursor: undefined }), "/projects?limit=200")
    assert.equal(withQuery("/projects"), "/projects")
    assert.equal(withQuery("/users", { projectId: "a b" }), "/users?projectId=a+b")
  })
})

describe("the client", () => {
  test("every request carries the bearer token and asks for JSON", async () => {
    const { fetch, calls } = scripted([() => json({ id: "x" })])
    await get(clientOver(fetch), "/company")
    assert.equal(calls[0].url, "http://api.test/company")
    assert.equal(calls[0].init.method, "GET")
    const headers = calls[0].init.headers as Record<string, string>
    assert.equal(headers.authorization, "Bearer t0k3n")
    assert.equal(headers.accept, "application/json")
    assert.equal(headers["content-type"], undefined)
    assert.equal(calls[0].init.signal, undefined, "no signal unless the client carries one")
  })

  test("a client carrying a reason gives it in the change-reason header, percent-encoded; one without gives no header (#291)", async () => {
    const reason = "Flyttet til boligselskabet – ny betaler"
    const { fetch, calls } = scripted([() => json({ id: "x" }), () => json({ id: "x" })])
    await patch({ ...clientOver(fetch), reason }, "/depots/x", { name: "Østerbro" })
    assert.equal((calls[0].init.headers as Record<string, string>)[CHANGE_REASON_HEADER], encodeURIComponent(reason))
    await patch(clientOver(fetch), "/depots/x", { name: "Østerbro" })
    assert.equal((calls[1].init.headers as Record<string, string>)[CHANGE_REASON_HEADER], undefined)
  })

  test("a client's signal reaches every fetch, and an aborted one is a problem of status 0 like any failed fetch", async () => {
    const controller = new AbortController()
    const { fetch, calls } = scripted([() => json({ items: [], nextCursor: null })])
    await listAll({ ...clientOver(fetch), signal: controller.signal }, "/projects")
    assert.equal(calls[0].init.signal, controller.signal)

    const aborting = (async (_input: RequestInfo | URL, init: RequestInit = {}) => {
      init.signal?.throwIfAborted()
      throw new Error("unreachable")
    }) as typeof fetch
    controller.abort()
    await assert.rejects(
      () => get({ ...clientOver(aborting), signal: controller.signal }, "/company"),
      (error: unknown) => {
        if (!isApiProblem(error)) throw error
        assert.equal(error.status, UNREACHABLE_STATUS)
        return true
      },
    )
  })

  test("listPage asks for the API's maximum page and hands the page back as it came", async () => {
    const { fetch, calls } = scripted([() => json({ items: [{ id: 1 }], nextCursor: "c1" })])
    const page = await listPage(clientOver(fetch), "/projects")
    assert.deepEqual(page, { items: [{ id: 1 }], nextCursor: "c1" })
    assert.equal(calls[0].url, `http://api.test/projects?limit=${PAGE_LIMIT_MAX}`)
  })

  test("listAll walks the cursor to the last page and keeps the other query members on every call", async () => {
    const { fetch, calls } = scripted([
      () => json({ items: [1, 2], nextCursor: "c1" }),
      () => json({ items: [3], nextCursor: "c2" }),
      () => json({ items: [], nextCursor: null }),
    ])
    const items = await listAll(clientOver(fetch), "/users", { projectId: "p" })
    assert.deepEqual(items, [1, 2, 3])
    assert.deepEqual(
      calls.map((call) => call.url),
      [`http://api.test/users?limit=${PAGE_LIMIT_MAX}&projectId=p`, `http://api.test/users?limit=${PAGE_LIMIT_MAX}&projectId=p&cursor=c1`, `http://api.test/users?limit=${PAGE_LIMIT_MAX}&projectId=p&cursor=c2`],
    )
  })

  test("create sends the body as JSON and answers the 201's body with its Location", async () => {
    const { fetch, calls } = scripted([() => json({ id: "p1", name: "Aarhus" }, 201, { location: "/projects/p1" })])
    const created = await create(clientOver(fetch), "/projects", { name: "Aarhus" })
    assert.deepEqual(created, { body: { id: "p1", name: "Aarhus" }, location: "/projects/p1" })
    assert.equal(calls[0].init.method, "POST")
    assert.equal((calls[0].init.headers as Record<string, string>)["content-type"], "application/json")
    assert.equal(calls[0].init.body, JSON.stringify({ name: "Aarhus" }))
  })

  test("create without a Location answers null for it", async () => {
    const { fetch } = scripted([() => json({ id: "p1" }, 201)])
    const created = await create(clientOver(fetch), "/projects", {})
    assert.equal(created.location, null)
  })

  test("patch, put and command use their methods and answer the body", async () => {
    const { fetch, calls } = scripted([() => json({ a: 1 }), () => json({ b: 2 }), () => json({ c: 3 })])
    const client = clientOver(fetch)
    assert.deepEqual(await patch(client, "/projects/p1", { name: "x" }), { a: 1 })
    assert.deepEqual(await put(client, "/roles/r1/grants", { grants: [] }), { b: 2 })
    assert.deepEqual(await command(client, "/users/u1/deactivate"), { c: 3 })
    assert.deepEqual(
      calls.map((call) => call.init.method),
      ["PATCH", "PUT", "POST"],
    )
    assert.equal(calls[2].init.body, undefined)
  })

  test("a refusal is thrown as the problem the API wrote, fields keyed by path", async () => {
    const { fetch } = scripted([() => problem(400, "The request body is invalid", [{ path: "name", message: "Give something other than whitespace" }])])
    await assert.rejects(
      () => create(clientOver(fetch), "/projects", { name: " " }),
      (error: unknown) => {
        if (!isApiProblem(error)) throw error
        assert.equal(error.status, 400)
        assert.equal(error.problem.detail, "The request body is invalid")
        assert.deepEqual(error.fields, { name: "Give something other than whitespace" })
        assert.equal(error.message, "Name: Give something other than whitespace")
        return true
      },
    )
  })

  // #679: the API writes a problem for every refusal, so a body that is none is a proxy's, answering in its place.
  test("a refusal whose body is not a problem is the API not answering: its status, and a sentence a person can read in place of the proxy's text", async () => {
    const envoy = "upstream connect error or disconnect/reset before headers. reset reason: remote connection failure, transport failure reason: delayed connect error: Connection refused"
    const { fetch } = scripted([() => new Response("gateway timeout", { status: 504 }), () => new Response(envoy, { status: 503, headers: { "content-type": "text/plain" } })])
    for (const status of [504, 503]) {
      await assert.rejects(
        () => get(clientOver(fetch), "/company"),
        (error: unknown) => {
          if (!isApiProblem(error)) throw error
          assert.equal(error.status, status, "the status stays, so a 5xx is still asked again")
          assert.equal(error.problem.detail, UNANSWERED_DETAIL)
          assert.ok(isUnanswered(error.problem))
          assert.equal(error.message, "The API could not be reached")
          return true
        },
      )
    }
  })

  test("a refusal the API wrote is never taken for the API not answering, a 503 of its own included", async () => {
    const { fetch } = scripted([() => problem(503, "Proof storage is not configured on this deployment")])
    await assert.rejects(
      () => get(clientOver(fetch), "/company"),
      (error: unknown) => {
        if (!isApiProblem(error)) throw error
        assert.equal(error.problem.detail, "Proof storage is not configured on this deployment")
        assert.equal(isUnanswered(error.problem), false)
        return true
      },
    )
  })

  test("a fetch that never reaches the API is a problem of status 0, never an HTTP status", async () => {
    const failing = (async () => {
      throw new TypeError("Failed to fetch")
    }) as typeof fetch
    await assert.rejects(
      () => get(clientOver(failing), "/company"),
      (error: unknown) => {
        if (!isApiProblem(error)) throw error
        assert.equal(error.status, UNREACHABLE_STATUS)
        assert.equal(error.problem.detail, UNANSWERED_DETAIL, "never the browser's own reason")
        assert.ok(isUnanswered(error.problem))
        return true
      },
    )
  })
})

describe("the problem reader", () => {
  test("a body refused for its fields is told by them alone, each by the form's label where the problem carries one and in words otherwise", () => {
    const refused = { type: "about:blank", title: "Bad Request", status: 400, detail: BODY_INVALID, errors: [{ path: "on", message: "After the period's first day" }, { path: "lines.2.wasteFractionId", message: "Not a waste fraction of this company" }] }
    assert.equal(problemSentence(refused), "On: After the period's first day; Lines 3 waste fraction: Not a waste fraction of this company")
    assert.equal(problemSentence(labelled(refused, { on: "Last day of service" })), "Last day of service: After the period's first day; Lines 3 waste fraction: Not a waste fraction of this company")
    assert.equal(labelled(genericProblem(409, "Taken"), { on: "Last day of service" }).labels, undefined, "a problem naming no field carries no labels")
    assert.equal(problemSentence({ ...refused, status: 409, detail: "Conflict over the period" }), "Conflict over the period — On: After the period's first day; Lines 3 waste fraction: Not a waste fraction of this company", "another detail still leads")
    const atEntry = "Planning area OP-CEN-01 is already in service area CA-Ø-2 over part of that period"
    assert.equal(problemSentence({ type: "about:blank", title: "Conflict", status: 409, detail: atEntry, errors: [{ path: "planningAreaIds.0", message: atEntry }] }), atEntry, "a field error repeating the detail is said once")
    assert.equal(problemSentence({ type: "about:blank", title: "Conflict", status: 409, detail: atEntry, errors: [{ path: "planningAreaIds.0", message: atEntry }, { path: "code", message: "Taken" }] }), `${atEntry} — Code: Taken`, "the other fields are still told")
    assert.deepEqual(["validTo", "containerIds", "boundary.boundary", "lines.0.quantity", "email"].map(pathWords), ["Valid to", "Containers", "Boundary", "Lines 1 quantity", "Email"])
  })

  test("reads a problem body and drops malformed field errors", () => {
    assert.deepEqual(problemOf({ type: "about:blank", title: "Conflict", status: 409, detail: "taken", errors: [{ path: "name", message: "m" }, { nope: true }] }), {
      type: "about:blank",
      title: "Conflict",
      status: 409,
      detail: "taken",
      errors: [{ path: "name", message: "m" }],
    })
  })

  test("refuses what is not a problem", () => {
    assert.equal(problemOf(null), null)
    assert.equal(problemOf({ title: "x" }), null)
    assert.equal(problemOf({ type: "about:blank", title: "OK", status: 200 }), null)
  })

  test("a generic problem carries the reason phrase and a refusal of the body as a whole is its message alone", () => {
    assert.equal(genericProblem(403).title, "Forbidden")
    assert.equal(problemSentence({ type: "about:blank", title: "Bad Request", status: 400, errors: [{ path: "", message: "Give at least one field to change" }] }), "Bad Request — Give at least one field to change")
    assert.equal(new ApiProblem(genericProblem(404, "No project x")).message, "No project x")
  })
})

describe("a file the API answers", () => {
  test("is named by its Content-Disposition, quoted or bare, and nothing without one", () => {
    assert.equal(fileNameOf('attachment; filename="transfer-note-2025-0001.pdf"'), "transfer-note-2025-0001.pdf")
    assert.equal(fileNameOf("attachment; filename=report.csv"), "report.csv")
    assert.equal(fileNameOf("attachment"), null)
    assert.equal(fileNameOf(null), null)
    assert.equal(fileNameOf('attachment; filename=""'), null)
    assert.equal(fileNameOf("attachment; filename*=UTF-8''f%C3%B8lgeseddel.pdf"), "følgeseddel.pdf", "the extended form, RFC 6266")
    assert.equal(fileNameOf("attachment; filename=\"plain.csv\"; filename*=UTF-8''extended.csv"), "extended.csv", "the extended form wins where both are given")
    assert.equal(fileNameOf("attachment; filename=\"plain.csv\"; filename*=UTF-8''%E0%A4%A"), "plain.csv", "a malformed escape leaves the plain name")
  })

  test("is asked for in the type wanted, and a refusal is the problem as for any read", async () => {
    const { fetch, calls } = scripted([() => problem(403, "Your role does not allow this")])
    await assert.rejects(getFile(clientOver(fetch), "/unloads/u-1/transfer-note", "application/pdf"), (error: unknown) => isApiProblem(error) && error.problem.status === 403)
    const headers = calls[0].init.headers as Record<string, string>
    assert.equal(headers.accept, "application/pdf")
    assert.equal(headers.authorization, "Bearer t0k3n")
  })
})
