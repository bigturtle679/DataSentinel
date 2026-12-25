import { it, expect } from "vitest"
import { qualityInput, rulesInput, csvInput } from "../../shared/src/quality.ts"
import { checkQuality } from "../src/quality.ts"
const check = (csv: string, rules: unknown) => checkQuality({ csv, rules: rulesInput.parse(rules) })
const required = { kind: "required", column: "id" }
it("profiles quoted commas, newlines, UTF-8 BOM and whitespace without returning raw cells", () => {
  const report = check('\uFEFFid,note\r\n1,"a,b"\r\n2,"line\r\ntwo"\r\n3,  ', [required])
  expect(report.profiles[1]).toEqual({ column: "note", missing: 1, distinct: 2 })
  expect(report.status).toBe("Pass")
  expect(JSON.stringify(report)).not.toContain("line")
})
it("marks every duplicate and counts overlapping failures once", () => {
  const r = check("id,cost\n1,-1\n1,bad\n,2\n2,3", [
    required,
    { column: "id", kind: "unique" },
    { column: "cost", kind: "range", min: 0, max: 3 },
  ])
  expect(r.checks.map((c) => c.records)).toEqual([[3], [1, 2], [1, 2]])
  expect(r.affected).toBe(3)
})
it("distinguishes no evaluated values from a pass", () => {
  const r = check("id,other\n,1", [{ column: "id", kind: "unique" }])
  expect(r.status).toBe("Incomplete")
  expect(r.checks[0].checked).toBe(0)
})
it("checks calendar dates, case sensitive enums and inclusive decimal bounds", () => {
  const r = check("d,s,n\n2024-02-29,ok,0\n2025-02-29,OK,1.50\n2025-13-57,no,0x1\n1/1/25,ok,2", [
    { column: "d", kind: "date" },
    { column: "s", kind: "allowed", values: ["ok"] },
    { column: "n", kind: "range", min: 0, max: 1.5 },
  ])
  expect(r.checks.map((c) => c.failed)).toEqual([3, 2, 2])
})
it.each([
  "",
  "id",
  "id,id\n1,2",
  "id,\n1,2",
  "id\n1,2",
  'id\n"open',
  "x\n1",
  "id\n" + "1\n".repeat(10001),
])("rejects invalid snapshot %#", (csv) => expect(() => check(csv, [required])).toThrow())
it("limits samples while preserving total failures", () => {
  const r = check("id\n" + "1\n".repeat(20), [{ kind: "unique", column: "id" }])
  expect(r.checks[0].records).toHaveLength(10)
  expect(r.affected).toBe(20)
})
it("rejects duplicate rules, contradictory bounds and oversized UTF-8 inputs", () => {
  expect(rulesInput.safeParse([required, required]).success).toBe(false)
  expect(rulesInput.safeParse([{ kind: "range", column: "x", min: 3, max: 2 }]).success).toBe(false)
  expect(csvInput.safeParse("é".repeat(524289)).success).toBe(false)
  expect(
    qualityInput.safeParse({ projectId: "a".repeat(24), name: "x", rules: [], csv: "x\n1" })
      .success,
  ).toBe(false)
})
