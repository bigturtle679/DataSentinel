import { z } from "zod"
const id = z.string().regex(/^[a-f0-9]{24}$/)
const minutes = z.number().int().min(1).max(525600)
export const pipelineInput = z.strictObject({
  projectId: id,
  name: z.string().trim().min(1).max(80),
  intervalMinutes: minutes,
  timeoutMinutes: minutes,
})
const instant = z.iso.datetime({ offset: true }).transform((t) => new Date(t).toISOString())
const base = z.strictObject({
  runId: z.string().trim().min(1).max(120),
  startedAt: instant,
  analysisId: id.optional(),
})
export const runInput = z
  .discriminatedUnion("status", [
    base.extend({ status: z.literal("running") }),
    base.extend({
      status: z.literal("succeeded"),
      finishedAt: instant,
      rows: z.number().int().nonnegative().optional(),
    }),
    base.extend({
      status: z.literal("failed"),
      finishedAt: instant,
      error: z.string().trim().min(1).max(1000),
    }),
  ])
  .refine((r) => r.status === "running" || r.finishedAt >= r.startedAt, "Finish precedes start")
export type Pipeline = z.infer<typeof pipelineInput> & { _id: string; createdAt: string }
export type Run = z.infer<typeof runInput>
export type Monitor = Pipeline & { runs: Run[] }
export function summarize(p: Monitor, now: number) {
  const latest = p.runs[0]
  const dueAt = Date.parse(latest?.startedAt ?? p.createdAt) + 60000 * p.intervalMinutes
  const overdue = p.runs.filter(
    (r) => r.status === "running" && now > Date.parse(r.startedAt) + 60000 * p.timeoutMinutes,
  )
  const completed = p.runs.filter((r) => r.status !== "running")
  const failed = completed.filter((r) => r.status === "failed").length
  const missed = now > dueAt
  const health =
    latest?.status === "failed"
      ? "Failed"
      : overdue.length
        ? "Overdue"
        : missed
          ? "Missed start"
          : !latest
            ? "Waiting"
            : latest.status === "running"
              ? "Running"
              : "Healthy"
  return {
    health,
    dueAt,
    missed,
    overdue,
    failed,
    completed: completed.length,
    successRate: completed.length
      ? Math.round((100 * (completed.length - failed)) / completed.length)
      : null,
  }
}
