import { describe, expect, it } from "vitest"

import { parseMessageBody } from "../message-body"

describe("parseMessageBody", () => {
  it("lays out an entry message as paragraphs, a heading and a list", () => {
    expect(
      parseMessageBody("Here's how to get in.\n\nYour access code: 7979\n\nHouse rules:\n• No pets\n• No smoking\nNote")
    ).toEqual([
      { type: "text", text: "Here's how to get in." },
      { type: "text", text: "Your access code: 7979" },
      { type: "heading", text: "House rules" },
      { type: "list", items: ["No pets", "No smoking"] },
      { type: "text", text: "Note" },
    ])
  })
  it("leaves ordinary text alone", () => {
    expect(parseMessageBody("See you at 4 - bring water")).toEqual([
      { type: "text", text: "See you at 4 - bring water" },
    ])
  })
})
