import { createHash } from "node:crypto"
import { indexed, type Table, type Column, type Foreign } from "./parser.ts"
export const base = { CRITICAL: 80, HIGH: 55, MEDIUM: 25, LOW: 5 }
export type Severity = keyof typeof base
type Compatibility = "BREAKING" | "POTENTIALLY_BREAKING" | "UNKNOWN" | "COMPATIBLE"
type Definition = Table | Column | string[] | Foreign | string | number | boolean | undefined
type Rule = [Severity, string, string, Compatibility?]
export type Change = {
  id: string
  type: string
  table: string
  column?: string
  before: Definition
  after: Definition
  severity: Severity
  compatibility: Compatibility
  reason: string
  recommendation: string
  affectedQueryIds: string[]
}
const widen: Rule = ["LOW", "Storage capacity increases.", "Check downstream size limits."]
const narrow: Rule = [
  "HIGH",
  "Existing values may exceed the new capacity.",
  "Profile maximum lengths and ranges before narrowing.",
]
const remove: Rule = [
  "CRITICAL",
  "Existing references may fail.",
  "Retain the old object until dependent queries have migrated.",
]
const keyLoss: Rule = [
  "CRITICAL",
  "Readers may lose stable row identity.",
  "Migrate key consumers and validate duplicates first.",
]
const integers = ["SMALLINT", "INTEGER", "BIGINT"]
function conversion(a: Column, b: Column): Rule {
  const x = integers.indexOf(a.type),
    y = integers.indexOf(b.type)
  if (x >= 0 && y >= 0) return y > x ? widen : narrow
  if (x >= 0 && ["VARCHAR", "TEXT", "CHAR"].includes(b.type))
    return [
      "HIGH",
      "Numeric operations may fail.",
      "Introduce an explicit conversion in readers.",
      "BREAKING",
    ]
  if (a.type === "TEXT" && b.length) return narrow
  return [
    "HIGH",
    "Conversion semantics require review.",
    "Test representative casts and client mappings.",
    "UNKNOWN",
  ]
}
function capacity(a: Column, b: Column): Rule {
  if (!b.precision) return widen
  if (!a.precision) return narrow
  const s = a.scale ?? 0,
    t = b.scale ?? 0
  const loss = [
    a.precision - s > b.precision - t ? "overflow" : "",
    s > t ? "rounding" : "",
  ].filter(Boolean)
  return loss.length
    ? [
        "HIGH",
        "Reduced capacity risks " + loss.join(" and ") + ".",
        "Preserve both integer digits and fractional scale.",
      ]
    : widen
}
const json = (x: Definition) => JSON.stringify(x)
export function compare(old: Table[], next: Table[]) {
  const changes: Change[] = []
  const left = indexed(old),
    right = indexed(next)
  for (const table of new Set([...left.keys(), ...right.keys()])) {
    const a = left.get(table),
      b = right.get(table)
    function add(
      type: string,
      before: Definition,
      after: Definition,
      [
        severity,
        reason,
        recommendation,
        compatibility = severity === "CRITICAL"
          ? "BREAKING"
          : severity === "LOW"
            ? "COMPATIBLE"
            : "POTENTIALLY_BREAKING",
      ]: Rule,
      column?: string,
    ) {
      const id = createHash("sha256")
        .update(JSON.stringify([type, table, column, before, after]))
        .digest("hex")
        .slice(0, 20)
      changes.push({
        id,
        type,
        table,
        column,
        before,
        after,
        severity,
        compatibility,
        reason,
        recommendation,
        affectedQueryIds: [],
      })
    }
    if (!a || !b) {
      if (a) add("TABLE_REMOVED", a, undefined, remove)
      else
        add("TABLE_ADDED", undefined, b, [
          "LOW",
          "New independent object.",
          "Review grants for new readers.",
        ])
      continue
    }
    const ac = indexed(a.columns),
      bc = indexed(b.columns)
    const original = a.columns.map((c) => c.name).filter((n) => bc.has(n)),
      current = b.columns.map((c) => c.name).filter((n) => ac.has(n))
    if (json(original) !== json(current))
      add("COLUMN_ORDER_CHANGED", original, current, [
        "MEDIUM",
        "Positional consumers may read different fields.",
        "Use explicit column lists.",
      ])
    for (const n of new Set([...ac.keys(), ...bc.keys()])) {
      const x = ac.get(n),
        y = bc.get(n)
      if (!x && y) {
        add(
          "COLUMN_ADDED",
          undefined,
          y,
          y.nullable
            ? ["LOW", "Named reads remain valid.", "Check wildcard consumers."]
            : y.type.endsWith("SERIAL") || (y.default && y.default !== "NULL")
              ? [
                  "MEDIUM",
                  "Omitted values use a generated or default value.",
                  "Verify the default suits existing writers.",
                ]
              : [
                  "HIGH",
                  "Inserts omitting this value may fail.",
                  "Backfill before enforcing NOT NULL.",
                  "BREAKING",
                ],
          n,
        )
        continue
      }
      if (!x || !y) {
        add("COLUMN_REMOVED", x, undefined, remove, n)
        continue
      }
      if (x.type !== y.type) add("COLUMN_TYPE_CHANGED", x, y, conversion(x, y), n)
      else {
        if (x.length !== y.length) {
          const up = (y.length ?? Infinity) > (x.length ?? Infinity)
          add(
            up ? "COLUMN_LENGTH_INCREASED" : "COLUMN_LENGTH_REDUCED",
            x,
            y,
            up ? widen : narrow,
            n,
          )
        }
        for (const k of ["precision", "scale"] as const)
          if (x[k] !== y[k]) add("COLUMN_" + k.toUpperCase() + "_CHANGED", x, y, capacity(x, y), n)
      }
      if (x.nullable !== y.nullable)
        add(
          "COLUMN_NULLABILITY_CHANGED",
          x.nullable,
          y.nullable,
          y.nullable
            ? ["MEDIUM", "Readers may receive nulls.", "Handle missing values in readers."]
            : ["HIGH", "Null writes may fail.", "Backfill nulls and update writers."],
          n,
        )
      if (x.default !== y.default) {
        const action =
          x.default === undefined ? "ADDED" : y.default === undefined ? "REMOVED" : "CHANGED"
        add(
          "COLUMN_DEFAULT_" + action,
          x.default,
          y.default,
          [
            action === "ADDED" ? "LOW" : action === "REMOVED" ? "HIGH" : "MEDIUM",
            "Omitted values may change or fail.",
            "Specify values explicitly in inserts.",
          ],
          n,
        )
      }
    }
    if (json(a.primary) !== json(b.primary))
      add(
        "PRIMARY_KEY_" + (!b.primary.length ? "REMOVED" : a.primary.length ? "CHANGED" : "ADDED"),
        a.primary,
        b.primary,
        a.primary.length
          ? keyLoss
          : ["HIGH", "Duplicate keys may fail.", "Check uniqueness and nulls."],
      )
    const previous = new Map(a.unique.map((k) => [json(k), k])),
      future = new Map(b.unique.map((k) => [json(k), k]))
    for (const [id, key] of previous)
      if (!future.has(id))
        add("UNIQUE_CONSTRAINT_REMOVED", key, undefined, [
          "MEDIUM",
          "Duplicate values become possible.",
          "Review deduplication assumptions.",
        ])
    for (const [id, key] of future)
      if (!previous.has(id))
        add("UNIQUE_CONSTRAINT_ADDED", undefined, key, [
          "HIGH",
          "Duplicate writes may fail.",
          "Check for duplicate groups.",
        ])
    const pending = new Map(b.foreign.map((f) => [json(f), f]))
    const lost = a.foreign.filter((f) => !pending.delete(json(f)))
    for (const f of lost) {
      const match = [...pending.values()].find((k) => json(k.keys) === json(f.keys))
      if (match) pending.delete(json(match))
      add(match ? "FOREIGN_KEY_CHANGED" : "FOREIGN_KEY_REMOVED", f, match, [
        match ? "HIGH" : "MEDIUM",
        "Related rows may follow different integrity rules.",
        "Check orphan rows and join paths.",
      ])
    }
    for (const f of pending.values())
      add("FOREIGN_KEY_ADDED", undefined, f, [
        "HIGH",
        "Unmatched writes may fail.",
        "Validate references before enforcement.",
      ])
  }
  return changes
}
