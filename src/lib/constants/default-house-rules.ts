export const DEFAULT_HOUSE_RULES: string[] = [
  "Shower before entering the space",
  "No food or drink inside the space",
  "Respect your session time - please exit promptly when your session ends",
  "No additional guests beyond your booking",
  "Leave the space as you found it",
  "No smoking or vaping on the property",
  "Keep noise to a minimum - be respectful of neighbors",
  "Report any damage or issues to the host immediately",
]

/**
 * listings.house_rules is a text column holding a JSON list, while profiles.house_rules is a real
 * array. Reads both, plus plain text with one rule per line.
 */
export function parseHouseRules(value: unknown): string[] {
  let source: unknown = value
  if (typeof value === "string") {
    try {
      source = JSON.parse(value)
    } catch {
      source = value.split("\n")
    }
    if (typeof source === "string") source = source.split("\n")
  }
  if (!Array.isArray(source)) return []
  return source
    .map((rule) => (typeof rule === "string" ? rule.trim() : ""))
    .filter((rule) => rule.length > 0)
}

export function resolveHouseRules(
  houseRules?: unknown,
  houseRulesCustom?: string | null
): {
  rules: string[]
  custom: string | null
  isDefault: boolean
} {
  const normalizedRules = parseHouseRules(houseRules)
  const hasRules = normalizedRules.length > 0
  const trimmedCustom = typeof houseRulesCustom === "string" ? houseRulesCustom.trim() : ""
  const hasCustom = trimmedCustom.length > 0

  return {
    rules: hasRules ? normalizedRules : DEFAULT_HOUSE_RULES,
    custom: hasCustom ? trimmedCustom : null,
    isDefault: !hasRules,
  }
}
