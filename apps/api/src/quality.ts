import type { Incident } from "../../../packages/shared/src/recovery.ts"
import { model, Schema } from "mongoose"
import { qualityInput, type QualityReport } from "../../../packages/shared/src/quality.ts"
import { runJob } from "./jobs.ts"
import { projectMonitors } from "./monitor.ts"
import { Failure } from "./config.ts"

type Stored = Omit<QualityReport, "_id" | "createdAt"> & { workspaceId: string; createdAt: Date }
const schema = new Schema<Stored>(
  {
    workspaceId: String,
    projectId: String,
    name: String,
    createdAt: { type: Date, default: Date.now },
    engineVersion: String,
    link: { type: new Schema({ pipelineId: String, runId: String }, { _id: false }) },
    runStartedAt: String,
    pipelineName: String,
    status: String,
    rows: Number,
    affected: Number,
    profiles: [Schema.Types.Mixed],
    checks: [Schema.Types.Mixed],
  },
  { versionKey: false },
)
schema.index({ workspaceId: 1, projectId: 1, createdAt: -1 })
const Reports = model("QualityReport", schema)
export const initQuality = () => Reports.init()
export const deleteQuality = (workspaceId: string, projectId: string) =>
  Reports.deleteMany({ workspaceId, projectId })
const missing = () => new Failure(404, "QUALITY", "Quality report unavailable.")
export function quality(workspaceId: string, getProject: (id: string) => Promise<unknown>) {
  const get = async (_id: string) => {
    const r = await Reports.findOne({ workspaceId, _id }, "-workspaceId").lean()
    if (!r) throw missing()
    return r
  }
  return {
    get,
    async list(projectId: string) {
      await getProject(projectId)
      return Reports.find({ workspaceId, projectId }, "-workspaceId -checks -profiles")
        .sort({ createdAt: -1, _id: -1 })
        .lean()
    },
    async create(body: unknown) {
      const { projectId, name, csv, rules, link } = qualityInput.parse(body)
      await getProject(projectId)
      let pipelineName, runStartedAt
      if (link) {
        const monitor = (await projectMonitors(workspaceId, projectId)).find(
          (p) => p._id === link.pipelineId,
        )
        const run = monitor?.runs.find((r) => r.runId === link.runId && r.status !== "running")
        if (!run || !monitor)
          throw new Failure(404, "RUN", "Choose a completed run from this project.")
        runStartedAt = run.startedAt
        pipelineName = monitor.name
      }
      const result = await runJob({ csv, rules })
      const { _id } = await Reports.create({
        workspaceId,
        projectId,
        name,
        link,
        runStartedAt,
        pipelineName,
        engineVersion: "1.0.0",
        ...result,
      })
      try {
        await getProject(projectId)
      } catch (e) {
        await Reports.deleteOne({ workspaceId, _id })
        throw e
      }
      return { _id }
    },
    async remove(_id: string) {
      if (!(await Reports.deleteOne({ workspaceId, _id })).deletedCount) throw missing()
    },
  }
}

export async function qualityIncident(
  workspaceId: string,
  projectId: string,
  pipelineId: string,
  runId: string | null,
  runStartedAt: string | undefined,
  qualityId: string,
): Promise<Incident> {
  if (!runId || !runStartedAt) throw missing()
  const report = await Reports.findOne({
    workspaceId,
    projectId,
    _id: qualityId,
    status: "Fail",
    "link.pipelineId": pipelineId,
    "link.runId": runId,
    runStartedAt,
  }).lean()
  if (!report) throw missing()
  const failures = report.checks
    .filter((c) => c.failed)
    .map((c) => c.rule.column + " (" + c.rule.kind + ")")
  return {
    kind: "Quality failure",
    qualityId,
    runId,
    time: report.createdAt.toISOString(),
    detail:
      report.name +
      " · " +
      report.affected +
      " of " +
      report.rows +
      " records affected. Failed checks include " +
      failures.slice(0, 5).join(", ") +
      ". ",
  }
}
