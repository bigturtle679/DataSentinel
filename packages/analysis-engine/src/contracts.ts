import type { Inputs } from "../../shared/src/input.ts"
import { canonical, indexed, Invalid, type Table } from "./parser.ts"
type Contract = Inputs["contracts"][number]
type Value = string | number | boolean
function evaluate(contract: Contract, map: Map<string, Table>) {
  const table = contract.table.includes(".") ? contract.table : "public." + contract.table
  const t = map.get(table)
  const violations: {
    name: string
    table: string
    column: string
    rule: string
    expected: Value
    actual: Value
    severity: "HIGH"
    explanation: string
    recommendation: string
  }[] = []
  function check(
    column: string,
    rule: string,
    expected: Value | undefined,
    actual: Value,
    pass = expected === actual,
  ) {
    if (expected !== undefined && !pass)
      violations.push({
        name: contract.name,
        table,
        column,
        rule,
        expected,
        actual,
        severity: "HIGH",
        explanation:
          rule === "required"
            ? "Required column is missing"
            : rule === "table present"
              ? "Required table is missing"
              : rule + " expected " + expected + ", found " + actual,
        recommendation:
          "Restore " + rule + " for " + (column || table) + " or agree a new contract version.",
      })
  }
  check("", "table present", true, !!t)
  const columns = indexed(t?.columns ?? [])
  for (const r of contract.columns) {
    const n = r.name,
      c = columns.get(n)
    let type: string | undefined
    try {
      type = r.type && canonical(r.type)
    } catch {
      throw new Invalid("Unsupported contract type for " + n, "contracts")
    }
    if (
      type &&
      ((r.minLengthCapacity && !["CHAR", "TEXT", "VARCHAR"].includes(type)) ||
        ((r.minPrecision || r.minScale !== undefined) && type !== "NUMERIC"))
    )
      throw new Invalid("Capacity conflicts with type for " + n, "contracts")
    if (!t) continue
    if (!c) {
      if (r.required) check(n, "required", true, false)
      continue
    }
    check(n, "type", type, c.type)
    check(n, "nullable", r.nullable, c.nullable)
    check(n, "primaryKey", r.primaryKey, t.primary.includes(n))
    check(
      n,
      "unique",
      r.unique,
      [t.primary, ...t.unique].some((k) => k.length === 1 && k[0] === n),
    )
    for (const [rule, min, value, valid] of [
      [
        "minLengthCapacity",
        r.minLengthCapacity,
        c.length,
        ["CHAR", "TEXT", "VARCHAR"].includes(c.type),
      ],
      ["minPrecision", r.minPrecision, c.precision, c.type === "NUMERIC"],
      ["minScale", r.minScale, c.scale, c.type === "NUMERIC"],
    ] as const)
      if (min !== undefined)
        check(
          n,
          rule,
          min,
          valid ? (value ?? "unbounded") : c.type,
          valid && (value === undefined || value >= min),
        )
  }
  if (!contract.allowAdditionalColumns)
    for (const n of columns.keys())
      if (!contract.columns.some((r) => r.name === n)) check(n, "additional column", false, true)
  return violations
}
export function validate(contracts: Contract[], old: Table[], next: Table[]) {
  const a = indexed(old),
    b = indexed(next)
  return contracts.map((c) => {
    const prev = evaluate(c, a),
      current = evaluate(c, b)
    const key = (v: (typeof prev)[number]) => JSON.stringify([v.column, v.rule])
    const existing = new Set(prev.map(key)),
      active = new Set(current.map(key))
    return {
      name: c.name,
      table: c.table,
      before: prev.length ? "FAIL" : "PASS",
      status: current.length ? "FAIL" : "PASS",
      violations: [
        ...current.map((v) => ({ ...v, state: existing.has(key(v)) ? "Existing" : "New" })),
        ...prev.filter((v) => !active.has(key(v))).map((v) => ({ ...v, state: "Resolved" })),
      ],
    }
  })
}
