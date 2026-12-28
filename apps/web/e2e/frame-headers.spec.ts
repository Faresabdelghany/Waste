import { expect, test } from "@playwright/test"

// The frame headers (#321) as a running server answers them: every page
// refuses to be framed. lib/__tests__/frame-headers.test.ts holds every path
// through Next's matcher; this holds what the server sends.

test("a page of the app refuses to be framed", async ({ request }) => {
  for (const path of ["/login", "/operate"]) {
    const response = await request.get(path)
    expect(response.headers()["content-security-policy"], path).toBe("frame-ancestors 'none'")
    expect(response.headers()["x-frame-options"], path).toBe("DENY")
  }
})
