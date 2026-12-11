import { describe, expect, it } from "vitest"

import { stripQuotedReply } from "@/lib/support-attachments/thread"

import { extractJsonObject } from "../classifier"

describe("extractJsonObject", () => {
  it("strips code fences", () => {
    expect(JSON.parse(extractJsonObject('```json\n{"a":1}\n```'))).toEqual({ a: 1 })
  })
  it("ignores a sentence before or after the object", () => {
    expect(JSON.parse(extractJsonObject('Here you go:\n{"a":{"b":2}}\nHope that helps.'))).toEqual({ a: { b: 2 } })
  })
  it("leaves a cut-off reply unparseable so the ticket is flagged", () => {
    expect(() => JSON.parse(extractJsonObject('{"a": "cut off mid'))).toThrow()
  })
})

describe("stripQuotedReply", () => {
  it("keeps only the new text of a flattened email reply", () => {
    expect(
      stripQuotedReply("Here is a photo. On Thu, Dec 10, 2026 at 9:58 PM thrml support <hello@usethrml.com> wrote: > Hi")
    ).toBe("Here is a photo.")
  })
  it("drops quoted lines in a multi-line reply", () => {
    expect(stripQuotedReply("Line one\nline two\n\nOn Thu, Dec 10 thrml wrote:\n> quoted")).toBe("Line one\nline two")
  })
})
