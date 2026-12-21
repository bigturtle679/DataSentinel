import { createHash, randomBytes } from "node:crypto"
import { model, Schema, Error as MongoError } from "mongoose"
import {
  pipelineInput,
  runInput,
  type Run,
  type Pipeline,
} from "../../../packages/shared/src/pipelines.ts"
import { Failure } from "./config.ts"
import { isDeepStrictEqual } from "node:util"
type Stored = Omit<Pipeline, "_id" | "createdAt"> & {
  workspaceId: string
  normalizedName: string
  tokenHash: string
  runs: Run[]
  createdAt: Date
}
const schema = new Schema<Stored>(
  {
    workspaceId: String,
    projectId: String,
    name: String,
    normalizedName: String,
    intervalMinutes: Number,
    timeoutMinutes: Number,
    tokenHash: String,
    runs: [Schema.Types.Mixed],
    createdAt: { type: Date, default: Date.now },
  },
  { optimisticConcurrency: true },
)
schema.index({ workspaceId: 1, projectId: 1, normalizedName: 1 }, { unique: true })
schema.index({ tokenHash: 1 }, { unique: true })
const Pipelines = model("Pipeline", schema)
const hash = (key: string) => createHash("sha256").update(key).digest("hex")
const missing = () => new Failure(404, "PIPELINE", "Pipeline unavailable")
const conflict = () =>
  new Failure(
    409,
    "RUN_CONFLICT",
    "Run ID already used. Preserve start time and use a new ID for retries.",
  )
const publicFields = "projectId name createdAt intervalMinutes timeoutMinutes runs"
export const initMonitor = () => Pipelines.init()
export const deleteMonitors = (workspaceId: string, projectId: string) =>
  Pipelines.deleteMany({ workspaceId, projectId })

function transition(runs: Run[], incoming: Run) {
  const previous = runs.find((r) => r.runId === incoming.runId)
  if (previous) {
    if (previous.startedAt !== incoming.startedAt) throw conflict()
    const { analysisId, ...event } = previous
    if (isDeepStrictEqual(event, incoming)) return null
    if (previous.status !== "running" || incoming.status === "running") throw conflict()
    if (analysisId) incoming = { ...incoming, analysisId }
  }
  const sorted = [incoming, ...runs.filter((r) => r !== previous)].sort((a, b) =>
    b.startedAt.localeCompare(a.startedAt),
  )
  const active = sorted.filter((r) => r.status === "running")
  if (active.length > 50)
    throw new Failure(409, "ACTIVE_LIMIT", "Finish pending runs before starting more.")

  // Retain by finish time, display by start time. A long-running job may finish last.
  const completed = sorted
    .filter((r) => r.status !== "running")
    .sort((a, b) => b.finishedAt.localeCompare(a.finishedAt))
    .slice(0, 50)
  const retained = sorted.filter((r) => r.status === "running" || completed.includes(r))
  if (!previous && !retained.includes(incoming))
    throw new Failure(409, "EXPIRED", "Run is older than retained history.")
  return retained
}
// Retry concurrent writes against the newest version so a late event cannot undo a terminal state.
async function update(
  filter: { tokenHash: string } | { workspaceId: string; _id: string },
  change: (runs: Run[]) => Run[] | null,
) {
  for (let i = 0; i < 5; i++) {
    const pipeline = await Pipelines.findOne(filter)
    if (!pipeline) throw missing()
    const next = change(pipeline.toObject().runs)
    if (!next) return
    pipeline.runs = next
    try {
      await pipeline.save()
      return
    } catch (e) {
      if (!(e instanceof MongoError.VersionError)) throw e
    }
  }
  throw new Failure(409, "BUSY", "Concurrent update. Retry the event.")
}
export async function ingest(auth: string | undefined, body: unknown) {
  const key = auth?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]
  if (!key) throw new Failure(401, "KEY", "Pipeline key required")
  const event = runInput.parse(body)
  if (event.analysisId) throw new Failure(400, "LINK", "Link reports from the browser workspace.")
  const latest = event.status === "running" ? event.startedAt : event.finishedAt
  if (Date.parse(latest) > Date.now() + 60000)
    throw new Failure(400, "TIME", "Check the event timestamp and clock.")
  await update({ tokenHash: hash(key) }, (runs) => transition(runs, event))
}
export async function projectMonitors(workspaceId: string, projectId: string) {
  const rows = await Pipelines.find({ workspaceId, projectId }, publicFields).lean()
  return rows.map((p) => ({ ...p, _id: String(p._id), createdAt: p.createdAt.toISOString() }))
}
export function monitoring(
  workspaceId: string,
  getProject: (id: string) => Promise<unknown>,
  hasReport: (projectId: string, id: string) => Promise<boolean>,
) {
  return {
    list: () => Pipelines.find({ workspaceId }, publicFields).sort({ createdAt: -1 }).lean(),
    async create(body: unknown) {
      const data = pipelineInput.parse(body)
      await getProject(data.projectId)
      const token = randomBytes(32).toString("hex")
      const p = await Pipelines.create({
        ...data,
        workspaceId,
        normalizedName: data.name.toLowerCase(),
        tokenHash: hash(token),
      })
      try {
        await getProject(data.projectId)
      } catch (e) {
        await Pipelines.deleteOne({ workspaceId, _id: p._id })
        throw e
      }
      return { _id: p.id, token }
    },
    async edit(_id: string, body: unknown) {
      const { projectId, ...data } = pipelineInput.parse(body)
      const result = await Pipelines.updateOne(
        { workspaceId, _id, projectId },
        { $set: { ...data, normalizedName: data.name.toLowerCase() }, $inc: { __v: 1 } },
      )
      if (!result.matchedCount) throw missing()
    },
    async rotate(_id: string) {
      const token = randomBytes(32).toString("hex")
      if (
        !(await Pipelines.findOneAndUpdate(
          { workspaceId, _id },
          { $set: { tokenHash: hash(token) }, $inc: { __v: 1 } },
        ))
      )
        throw missing()
      return { token }
    },
    async remove(_id: string) {
      const deleted = await Pipelines.findOneAndDelete({ workspaceId, _id })
      if (!deleted) throw missing()
      return deleted.projectId
    },
    async link(_id: string, runId: string, analysisId: string | null) {
      const p = await Pipelines.findOne({ workspaceId, _id }, "projectId").lean()
      if (!p) throw missing()
      if (analysisId && !(await hasReport(p.projectId, analysisId)))
        throw new Failure(404, "REPORT", "Choose a report from this project.")
      await update({ workspaceId, _id }, (runs) => {
        const run = runs.find((r) => r.runId === runId)
        if (!run) throw new Failure(404, "RUN", "Run unavailable")
        if (analysisId) run.analysisId = analysisId
        else delete run.analysisId
        return runs
      })
    },
  }
}
