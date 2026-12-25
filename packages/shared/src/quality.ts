import { z } from "zod"
import { bytes, mb } from "./input.ts"

const column = z.string().trim().min(1).max(100)
const id = z.string().regex(/^[a-f0-9]{24}$/)
export const csvInput = z
  .string()
  .refine((s) => bytes(s) <= mb, "CSV exceeds 1 MiB")
  .refine((s) => s.trim().length > 0, "Provide a CSV header and records")
const rule = z
  .discriminatedUnion("kind", [
    z.strictObject({ column, kind: z.literal("required") }),
    z.strictObject({ column, kind: z.literal("unique") }),
    z.strictObject({ column, kind: z.literal("date") }),
    z.strictObject({
      column,
      kind: z.literal("range"),
      min: z.number().optional(),
      max: z.number().optional(),
    }),
    z.strictObject({ column, kind: z.literal("allowed"), values: z.array(column).min(1).max(50) }),
  ])
  .refine(
    (r) => r.kind !== "range" || r.min === undefined || r.max === undefined || r.min <= r.max,
    "Minimum exceeds maximum",
  )
export const rulesInput = z
  .array(rule)
  .min(1)
  .max(50)
  .refine(
    (rs) => new Set(rs.map((r) => r.kind + ":" + r.column)).size === rs.length,
    "Duplicate check on the same column",
  )
export const qualityInput = z.strictObject({
  projectId: id,
  name: z.string().trim().min(1).max(80),
  csv: csvInput,
  rules: rulesInput,
  link: z.strictObject({ pipelineId: id, runId: z.string().trim().min(1).max(120) }).optional(),
})
export type QualityInput = z.infer<typeof qualityInput>
export type Rule = z.infer<typeof rule>
export type QualityJob = { csv: string; rules: Rule[] }
export type Profile = { column: string; missing: number; distinct: number }
export type Check = {
  rule: Rule
  checked: number
  failed: number
  records: number[]
  status: "Pass" | "Fail" | "No values"
}
export type QualityResult = {
  rows: number
  affected: number
  profiles: Profile[]
  checks: Check[]
  status: "Pass" | "Fail" | "Incomplete"
}
export type QualityReport = QualityResult &
  Omit<QualityInput, "csv" | "rules"> & {
    _id: string
    createdAt: string
    runStartedAt?: string
    pipelineName?: string
    engineVersion: string
  }
export type QualitySummary = Omit<QualityReport, "profiles" | "checks">
