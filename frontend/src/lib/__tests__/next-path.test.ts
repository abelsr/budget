import { describe, expect, it } from "vitest"

import { safeNext } from "@/lib/next-path"

describe("safeNext", () => {
  it("keeps same-origin paths", () => {
    expect(safeNext("/authorize?request=abc")).toBe("/authorize?request=abc")
  })
  it("rejects other origins and empty values", () => {
    for (const value of [null, "", "https://evil.com", "//evil.com", "/\\evil.com", "authorize"]) {
      expect(safeNext(value)).toBeNull()
    }
  })
})
