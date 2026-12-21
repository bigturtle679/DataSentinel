import { it, expect } from "vitest"
import { planRecovery } from "../src/recovery.ts"
import type { Monitor } from "../../shared/src/pipelines.ts"
const now = Date.UTC(2026, 0, 1)
const t = new Date(now).toISOString()
const failed = {
  status: "failed",
  runId: "x",
  startedAt: t,
  finishedAt: t,
  error: "missing column id",
} as const
const m: Monitor = {
  name: "Extract",
  _id: "a",
  projectId: "p",
  intervalMinutes: 60,
  timeoutMinutes: 5,
  createdAt: t,
  runs: [failed],
}
it.each([
  ["column x does not exist", "Schema mismatch"],
  ["forbidden", "Access failure"],
  ["duplicate key", "Constraint violation"],
  ["timeout", "Service interruption"],
  ["malformed", "Input or format problem"],
  ["other", "Unclassified failure"],
])("suggests checks for %s", (error, diagnosis) => {
  expect(planRecovery([{ ...m, runs: [{ ...failed, error }] }], [], "a", "x", now).diagnosis).toBe(
    diagnosis,
  )
})
it("separates overdue from missing and rejects premature or stale requests", () => {
  const running = { ...m, runs: [{ status: "running" as const, runId: "x", startedAt: t }] }
  expect(() => planRecovery([running], [], "a", "x", now)).toThrow()
  expect(planRecovery([running], [], "a", "x", now + 360000).diagnosis).toBe("Runtime exceeded")
  expect(planRecovery([running], [], "a", null, now + 3700000).diagnosis).toContain("Scheduling")
})
it("warns about active consumers, a deleted report and successful follow-up", () => {
  const p = {
    ...m,
    runs: [
      { ...failed, analysisId: "deleted" },
      { status: "succeeded" as const, startedAt: t, finishedAt: t, runId: "new" },
    ],
  }
  const consumer = {
    ...m,
    name: "Load",
    _id: "b",
    runs: [{ status: "running" as const, runId: "y", startedAt: t }],
  }
  const plan = planRecovery([consumer, p], [{ source: "a", target: "b" }], "a", "x", now)
  expect(plan.warnings).toHaveLength(3)
  expect(plan.steps[3].title).toContain("Extract")
  expect(plan.steps[4].instruction).toContain("Verify inputs from Extract")
})
