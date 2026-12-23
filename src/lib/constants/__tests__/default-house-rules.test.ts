import { describe, expect, it } from "vitest"

import { DEFAULT_HOUSE_RULES, resolveHouseRules } from "../default-house-rules"

describe("resolveHouseRules", () => {
  it("reads the host's rules from the JSON text a listing stores", () => {
    expect(resolveHouseRules('["No pets","Leave it as you found it"]')).toEqual({
      rules: ["No pets", "Leave it as you found it"],
      custom: null,
      isDefault: false,
    })
  })
  it("reads arrays and one rule per line", () => {
    expect(resolveHouseRules([" No pets ", ""]).rules).toEqual(["No pets"])
    expect(resolveHouseRules("No pets\nNo smoking").rules).toEqual(["No pets", "No smoking"])
  })
  it("uses the defaults only when there are none", () => {
    for (const empty of [null, undefined, "", "[]", []]) {
      expect(resolveHouseRules(empty)).toMatchObject({ rules: DEFAULT_HOUSE_RULES, isDefault: true })
    }
  })
})
