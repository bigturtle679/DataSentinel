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
      let pipelineName
      if (link) {
        const monitor = (await projectMonitors(workspaceId, projectId)).find(
          (p) => p._id === link.pipelineId,
        )
        if (!monitor?.runs.some((r) => r.runId === link.runId && r.status !== "running"))
          throw new Failure(404, "RUN", "Choose a completed run from this project.")
        pipelineName = monitor.name
      }
      const result = await runJob({ csv, rules })
      const { _id } = await Reports.create({
        workspaceId,
        projectId,
        name,
        link,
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
