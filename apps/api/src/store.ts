import { initMonitor, monitoring, deleteMonitors } from "./monitor.ts"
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
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 3000 })
  await Promise.all([Projects.init(), Analyses.init(), initMonitor()])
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
  return {
    monitor: monitoring(workspaceId, getProject, async (projectId, _id) =>
      Boolean(await Analyses.exists({ workspaceId, projectId, _id })),
    ),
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
