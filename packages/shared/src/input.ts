import { z } from "zod"
export const mb = 1024 ** 2
export const bytes = (s: string) => new TextEncoder().encode(s).length
const name = z.string().trim().min(1).max(80)
const description = z.string().max(500).default("")
export const project = z.strictObject({
  name,
  description,
  dialect: z.literal("postgresql").default("postgresql"),
})
const sqlText = (limit: number) =>
  z
    .string()
    .refine((s) => !!s.trim(), "SQL required")
    .refine((s) => bytes(s) <= limit, "SQL exceeds byte limit")
export const schema = z.strictObject({
  sql: sqlText(mb),
  dialect: z.literal("postgresql").default("postgresql"),
})
const distinct = (a: { name: string }[]) =>
  new Set(a.map((x) => x.name.toLowerCase())).size === a.length
const flag = z.boolean().optional()
const minimum = z.number().int().positive().optional()
const rule = z
  .strictObject({
    name: z.string().min(1).max(63),
    type: name.optional(),
    required: z.boolean().default(true),
    nullable: flag,
    unique: flag,
    primaryKey: flag,
    minLengthCapacity: minimum,
    minPrecision: minimum,
    minScale: z.number().int().nonnegative().optional(),
  })
  .refine(
    (r) =>
      !(r.primaryKey && r.nullable) &&
      !(r.minLengthCapacity && (r.minPrecision || r.minScale !== undefined)),
    "Conflicting constraints",
  )
const contracts = z
  .array(
    z.strictObject({
      version: z.literal(1),
      name,
      table: z.string().trim().min(1).max(140),
      columns: z
        .array(rule)
        .max(200)
        .refine((a) => new Set(a.map((x) => x.name)).size === a.length, "Duplicate column"),
      allowAdditionalColumns: z.boolean().default(true),
    }),
  )
  .max(50)
  .refine(distinct, "Duplicate contract name")
  .refine((a) => bytes(JSON.stringify(a)) <= mb / 2, "Contracts exceed 512 KiB")
export const inputs = z.strictObject({
  existingSchemaSql: sqlText(mb),
  proposedSchemaSql: sqlText(mb),
  queries: z
    .array(z.strictObject({ name, sql: sqlText(25 * 1024), description }))
    .max(100)
    .refine((a) => bytes(a.map((q) => q.sql).join("")) <= mb, "Combined queries exceed 1 MiB")
    .default([]),
  contracts: contracts.default([]),
})
export const submission = inputs.extend({ name, projectId: z.string().regex(/^[a-f\d]{24}$/i) })
export type Inputs = z.infer<typeof inputs>
export type Project = z.infer<typeof project> & {
  _id: string
  createdAt: string
  updatedAt: string
}

export type ValidationCounts = {
  valid: boolean
  tableCount: number
  columnCount: number
  warnings: string[]
}
