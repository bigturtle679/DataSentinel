import { z } from "zod"
import { summarize, type Monitor } from "./pipelines.ts"
const id = z.string().regex(/^[a-f0-9]{24}$/)
export const edge = z.strictObject({ source: id, target: id })
export const graphInput = z.strictObject({
  edges: z.array(edge).max(500),
  revision: z.number().int().nonnegative(),
})
export const requestPlan = z.strictObject({
  projectId: id,
  pipelineId: id,
  qualityId: id.optional(),
  runId: z.string().min(1).max(120).nullable(),
  revision: z.number().int().nonnegative(),
})
export type Graph = z.infer<typeof graphInput>
export type Edge = z.infer<typeof edge>
export type Incident = {
  runId: string | null
  qualityId?: string
  kind: "Quality failure" | "Failed" | "Overdue" | "Missed start"
  time: string
  detail: string
  analysisId?: string
}
export function incidents(m: Monitor, now: number) {
  const state = summarize(m, now)
  const result: Incident[] = []
  if (state.missed)
    result.push({
      runId: null,
      kind: "Missed start",
      time: new Date(state.dueAt).toISOString(),
      detail: "No start event received by the expected deadline.",
    })
  for (const r of m.runs) {
    if (r.status !== "failed" && !state.overdue.includes(r)) continue
    result.push({
      runId: r.runId,
      kind: r.status === "failed" ? "Failed" : "Overdue",
      time: r.status === "failed" ? r.finishedAt : r.startedAt,
      detail:
        r.status === "failed" ? r.error : "No completion within " + m.timeoutMinutes + " minutes.",
      analysisId: r.analysisId,
    })
  }
  return result
}
export type Evidence = {
  id: string
  name: string
  breaking: number
  violations: number
  verdict: string
}
export type RecoveryStep = { title: string; instruction: string }
export type Impact = {
  id: string
  name: string
  stage: number
  health: string
  parents: string[]
  active: boolean
}
export type PlanBody = {
  pipelineName: string
  incident: Incident
  diagnosis: string
  review?: Evidence
  impact: Impact[]
  steps: RecoveryStep[]
  warnings: string[]
}
export type Plan = PlanBody & {
  _id: string
  projectId: string
  pipelineId: string
  createdAt: string
  progress: number
  version: number
  graphRevision: number
}
