import { expect, it } from "vitest"
import { runInput, summarize, type Monitor, type Run } from "./pipelines.ts"
const start = Date.UTC(2026, 0, 1)
const at = (minutes: number) => new Date(start + minutes * 60000).toISOString()
const running = { runId: "job", startedAt: at(0), status: "running" } as const
const pipeline: Monitor = {
  _id: "p",
  projectId: "a",
  createdAt: at(0),
  intervalMinutes: 60,
  timeoutMinutes: 10,
  name: "Test",
  runs: [],
}
const check = (time: number, ...runs: Run[]) =>
  summarize({ ...pipeline, runs }, start + time * 60000)
it("distinguishes waiting from missing the first start", () => {
  expect(check(60)).toMatchObject({ health: "Waiting", successRate: null })
  expect(check(61).health).toBe("Missed start")
})
it("does not fabricate a failure on timeout", () => {
  expect(check(10, running).health).toBe("Running")
  expect(check(11, running)).toMatchObject({ health: "Overdue", failed: 0, successRate: null })
})
it("keeps stalled overlapping runs visible after a success", () => {
  const ok = {
    ...running,
    runId: "2",
    status: "succeeded",
    startedAt: at(11),
    finishedAt: at(12),
  } as const
  expect(check(15, ok, running)).toMatchObject({ health: "Overdue", successRate: 100 })
  expect(check(15, ok).health).toBe("Healthy")
  const bad = { ...running, status: "failed", finishedAt: at(2), error: "Missing column" } as const
  expect(check(62, bad)).toMatchObject({ health: "Failed", missed: true })
  expect(check(20, ok, bad)).toMatchObject({ health: "Healthy", successRate: 50 })
})
it("normalizes offsets and rejects contradictory events", () => {
  expect(runInput.parse({ ...running, startedAt: "2026-01-01T05:30:00+05:30" })).toEqual(running)
  for (const data of [
    { finishedAt: at(1) },
    { status: "failed", finishedAt: at(1) },
    { status: "succeeded", finishedAt: at(-1) },
    { status: "succeeded", finishedAt: at(1), rows: -1 },
  ])
    expect(runInput.safeParse({ ...running, ...data }).success).toBe(false)
})
