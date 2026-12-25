import { parse } from "csv-parse/sync"
import type { QualityJob, QualityResult, Rule, Check } from "../../shared/src/quality.ts"
export class CsvError extends Error {}
function read(csv: string): string[][] {
  try {
    return parse(csv, { bom: true, skip_empty_lines: true, to: 10002, max_record_size: 65536 })
  } catch {
    throw new CsvError("Malformed CSV. Check quoting, column counts and the 64 KiB record limit.")
  }
}
function accepts(rule: Rule, value: string, duplicates: Set<string>) {
  switch (rule.kind) {
    case "required":
      return value !== ""
    case "unique":
      return !duplicates.has(value)
    case "allowed":
      return rule.values.includes(value)
    case "date": {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
      const d = new Date(value + "T00:00:00Z")
      return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value
    }
    case "range": {
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value)) return false
      const n = Number(value)
      return Number.isFinite(n) && n >= (rule.min ?? -Infinity) && n <= (rule.max ?? Infinity)
    }
  }
}
export function checkQuality({ csv, rules }: QualityJob): QualityResult {
  const [header, ...rows] = read(csv)
  if (!header || !rows.length || rows.length > 10000)
    throw new CsvError("Provide a header and 1–10,000 data records.")
  const names = header.map((x) => x.trim())
  if (
    names.length > 100 ||
    names.some((n) => !n || n.length > 100) ||
    new Set(names).size !== names.length
  )
    throw new CsvError("Use 1–100 unique, nonempty column names of at most 100 characters.")
  for (const r of rules)
    if (!names.includes(r.column)) throw new CsvError("CSV has no column named " + r.column)
  const affected = new Set<number>()
  const checks: Check[] = []
  const profiles = names.map((column, index) => {
    const values = rows.map((row) => row[index].trim())
    const seen = new Set<string>(),
      duplicates = new Set<string>()
    let missing = 0
    for (const value of values) {
      if (!value) missing++
      else if (seen.has(value)) duplicates.add(value)
      else seen.add(value)
    }
    for (const rule of rules.filter((r) => r.column === column)) {
      let failed = 0,
        checked = 0
      const records: number[] = []
      values.forEach((value, i) => {
        if (!value && rule.kind !== "required") return
        checked++
        if (accepts(rule, value, duplicates)) return
        failed++
        affected.add(i)
        if (records.length < 10) records.push(i + 1)
      })
      checks.push({
        rule,
        checked,
        failed,
        records,
        status: failed ? "Fail" : checked ? "Pass" : "No values",
      })
    }
    return { column, missing, distinct: seen.size }
  })
  return {
    rows: rows.length,
    affected: affected.size,
    profiles,
    checks,
    status: affected.size
      ? "Fail"
      : !checks.length || checks.some((c) => !c.checked)
        ? "Incomplete"
        : "Pass",
  }
}
