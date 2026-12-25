import { quality, initQuality, deleteQuality } from "./quality.ts"
import { recovery, initPlans, deletePlans } from "./recovery.ts"
import { projectMonitors, initMonitor, monitoring, deleteMonitors } from "./monitor.ts"
import mongoose, { Schema, model } from "mongoose"
import { mb, type Inputs, type Project } from "../../../packages/shared/src/input.ts"
import { demo } from "../../../fixtures/demo/index.ts"
import { Failure } from "./config.ts"
import { runJob } from "./jobs.ts"
const projectSchema = new Schema(
  {
    workspaceId: String,
    name: String,
    description: String,
    dialect: { type: String, default: "postgresql" },
    normalizedName: String,
    deleting: { type: Boolean, default: false },
    demo: Boolean,
    revision: { type: Number, default: 0 },
    edges: [
      new Schema(
        { source: { type: String, required: true }, target: { type: String, required: true } },
        { _id: false },
      ),
    ],
  },
  { timestamps: true, versionKey: false },
)
projectSchema.index({ workspaceId: 1, normalizedName: 1 }, { unique: true })
projectSchema.index(
  { workspaceId: 1, demo: 1 },
  { unique: true, partialFilterExpression: { demo: true } },
)
const analysisSchema = new Schema(
  { workspaceId: String, projectId: String, projectName: String, name: String, createdAt: Date },
  { strict: false, versionKey: false, minimize: false },
)
analysisSchema.index({ workspaceId: 1, createdAt: -1 })
analysisSchema.index({ workspaceId: 1, projectId: 1, createdAt: -1 })
const Projects = model("Project", projectSchema),
  Analyses = model("Analysis", analysisSchema)
export async function connect(uri: string) {
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: uri.startsWith("mongodb+srv:") ? 15000 : 3000,
  })
  await Promise.all([Projects.init(), Analyses.init(), initMonitor(), initPlans(), initQuality()])
}
function found<T>(item: T | null) {
  if (!item) throw new Failure(404, "NOT_FOUND", "Resource unavailable")
  return item
}
const visible = "name description dialect createdAt updatedAt"
const normalize = (name: string) => name.trim().toLowerCase()
export function workspace(workspaceId: string) {
  const active = { workspaceId, deleting: false }
  const getProject = async (_id: string) =>
    found(await Projects.findOne({ ...active, _id }, visible).lean())
  async function save(projectId: string, name: string, inputs: Inputs) {
    const project = await getProject(projectId)
    const result = await runJob(inputs)
    const record = {
      workspaceId,
      projectId,
      name,
      projectName: project.name,
      createdAt: new Date(),
      inputs,
      ...result,
    }
    if (mongoose.mongo.BSON.calculateObjectSize(record) > 12 * mb - 1024)
      throw new Failure(413, "REPORT_SIZE", "Report exceeds 12 MiB")
    const { _id } = await Analyses.create(record)
    if (!(await Projects.exists({ ...active, _id: projectId }))) {
      await Analyses.deleteOne({ workspaceId, _id })
      throw new Failure(409, "DELETED", "Project deleted during analysis")
    }
    return { _id }
  }

  const monitor = monitoring(workspaceId, getProject, async (projectId, _id) =>
    Boolean(await Analyses.exists({ workspaceId, projectId, _id })),
  )
  return {
    quality: quality(workspaceId, getProject),
    monitor,
    async removeMonitor(id: string) {
      const projectId = await monitor.remove(id)
      await Projects.updateOne(
        { ...active, _id: projectId },
        { $pull: { edges: { $or: [{ source: id }, { target: id }] } }, $inc: { revision: 1 } },
      )
    },
    recovery: recovery(workspaceId, {
      async graph(_id) {
        const p = found(await Projects.findOne({ ...active, _id }, "revision edges").lean())
        return { edges: p.edges ?? [], revision: p.revision ?? 0 }
      },
      async replace(_id, { edges, revision }) {
        const check =
          revision === 0
            ? { $or: [{ revision: 0 }, { revision: { $exists: false } }] }
            : { revision }
        return !!(
          await Projects.updateOne(
            { ...active, _id, ...check },
            { $set: { edges }, $inc: { revision: 1 } },
          )
        ).matchedCount
      },
      pipelines: (projectId) => projectMonitors(workspaceId, projectId),
      async review(projectId, _id) {
        const record = await Analyses.findOne(
          { workspaceId, projectId, _id },
          "name summary",
        ).lean<{
          name: string
          summary: { breaking: number; violations: number; verdict: string }
        }>()
        if (record) {
          const { breaking, violations, verdict } = record.summary
          return { id: _id, name: record.name, breaking, violations, verdict }
        }
      },
    }),
    getProject,
    save,
    projects: () => Projects.find(active, visible).sort({ updatedAt: -1 }).lean(),
    async create(data: Pick<Project, "name" | "description" | "dialect">) {
      const p = await Projects.create({
        ...data,
        workspaceId,
        normalizedName: normalize(data.name),
      })
      return getProject(p.id)
    },
    async edit(_id: string, data: Partial<Pick<Project, "name" | "description">>) {
      return found(
        await Projects.findOneAndUpdate(
          { ...active, _id },
          { ...data, ...(data.name ? { normalizedName: normalize(data.name) } : {}) },
          { returnDocument: "after", projection: visible },
        ).lean(),
      )
    },
    async removeProject(_id: string) {
      found(await Projects.findOneAndUpdate({ workspaceId, _id }, { deleting: true }))
      await deleteQuality(workspaceId, _id)
      await deletePlans(workspaceId, _id)
      await deleteMonitors(workspaceId, _id)
      await Analyses.deleteMany({ workspaceId, projectId: _id })
      await Projects.deleteOne({ workspaceId, _id })
    },
    history: () =>
      Analyses.find(
        { workspaceId },
        "name projectId projectName createdAt summary engineVersion rulesVersion",
      )
        .sort({ createdAt: -1 })
        .lean(),
    async getAnalysis(_id: string) {
      return found(await Analyses.findOne({ workspaceId, _id }, "-workspaceId").lean())
    },
    async removeAnalysis(_id: string) {
      found(await Analyses.findOneAndDelete({ workspaceId, _id }))
    },
    async demonstration() {
      const name = "Northstar Commerce"
      const p = await Projects.findOneAndUpdate(
        { ...active, demo: true },
        {
          $setOnInsert: {
            name,
            normalizedName: normalize(name),
            description: "E-commerce reporting and fulfillment",
          },
        },
        { upsert: true, returnDocument: "after" },
      )
      return save(p.id, "Commerce schema review", demo)
    },
  }
}
