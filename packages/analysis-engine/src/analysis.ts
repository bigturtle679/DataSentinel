import { snapshot, type Table } from "./parser.ts"
import { compare, base, type Severity } from "./compare.ts"
import { validate } from "./contracts.ts"
import { impacts } from "./queries.ts"
import { suggestions } from "./renames.ts"
import type { Inputs } from "../../shared/src/input.ts"
export function score(findings: { severity: Severity }[], affected: number) {
  const counts = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 }
  let highest = 0
  for (const f of findings) {
    counts[f.severity]++
    highest = Math.max(highest, base[f.severity])
  }
  const extra = (n: number, weight: number, cap: number) =>
    Math.min(cap, Math.max(0, n - 1) * weight)
  const points = {
    highest,
    critical: extra(counts.CRITICAL, 5, 10),
    high: extra(counts.HIGH, 2, 8),
    medium: extra(counts.MEDIUM, 1, 5),
    queries: Math.min(10, affected * 2),
  }
  const risk = Math.min(
    100,
    Object.values(points).reduce((a, b) => a + b, 0),
  )
  return {
    risk,
    points,
    counts,
    category:
      risk >= 80
        ? "Critical"
        : risk >= 50
          ? "High"
          : risk >= 20
            ? "Moderate"
            : risk
              ? "Low"
              : "No detected risk",
  }
}
export async function analyzeTables(
  existing: Table[],
  proposed: Table[],
  { queries, contracts }: Pick<Inputs, "queries" | "contracts">,
) {
  const changes = compare(existing, proposed)
  const contractResults = validate(contracts, existing, proposed)
  const active = contractResults.flatMap((c) => c.violations.filter((v) => v.state !== "Resolved"))
  const queryImpacts = await impacts(queries, existing, proposed, changes)
  const warnings = queryImpacts.flatMap((q) => q.unresolved.map((w) => q.name + ": " + w))
  for (const c of changes)
    if (c.compatibility === "UNKNOWN")
      warnings.push("Unknown conversion: " + c.table + "." + c.column)
  const affected = new Set(changes.flatMap((c) => c.affectedQueryIds)).size
  const result = score([...changes, ...active], affected)
  const breaking = changes.filter((c) => c.compatibility === "BREAKING").length
  const verdict =
    breaking ||
    active.length ||
    result.counts.CRITICAL ||
    queryImpacts.some((q) => q.status === "BROKEN_REFERENCE")
      ? "Block pending review"
      : warnings.length || result.counts.HIGH
        ? "Manual review required"
        : changes.length
          ? "Proceed with caution"
          : "No detected structural incompatibility"
  return {
    engineVersion: "1.0.0",
    rulesVersion: "1.0.0",
    summary: {
      ...result,
      breaking,
      affected,
      violations: active.length,
      total: changes.length,
      complete: !warnings.length,
      verdict,
    },
    changes,
    contractResults,
    queryImpacts,
    warnings,
    renames: suggestions(changes),
    existing,
    proposed,
  }
}
export async function analyze(input: Inputs) {
  return analyzeTables(
    await snapshot(input.existingSchemaSql, "existingSchemaSql"),
    await snapshot(input.proposedSchemaSql, "proposedSchemaSql"),
    input,
  )
}
export type Report = Awaited<ReturnType<typeof analyze>>
export type RecordSummary = Pick<Report, "summary" | "engineVersion" | "rulesVersion"> & {
  _id: string
  name: string
  projectId: string
  projectName: string
  createdAt: string
}
export type Analysis = RecordSummary & Report & { inputs: Inputs }
