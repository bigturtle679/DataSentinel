import { qualityIncident } from "./quality.ts"
import { Schema, model } from "mongoose"
import { z } from "zod"
import {
  graphInput,
  requestPlan,
  type Graph,
  type Evidence,
} from "../../../packages/shared/src/recovery.ts"
import type { Monitor } from "../../../packages/shared/src/pipelines.ts"
import { planRecovery } from "../../../packages/analysis-engine/src/recovery.ts"
import { topology } from "../../../packages/analysis-engine/src/topology.ts"
import { Failure } from "./config.ts"
const schema = new Schema(
  {
    workspaceId: String,
    projectId: String,
    pipelineId: String,
    createdAt: Date,
    graphRevision: Number,
    progress: Number,
    version: Number,
    steps: [Schema.Types.Mixed],
  },
  { strict: false, versionKey: false },
)
schema.index({ workspaceId: 1, projectId: 1, createdAt: -1 })
const Plans = model("RecoveryPlan", schema)
export const initPlans = () => Plans.init()
export const deletePlans = (workspaceId: string, projectId: string) =>
  Plans.deleteMany({ workspaceId, projectId })
const unavailable = () => new Failure(404, "PLAN", "Plan not found.")
const stale = () =>
  new Failure(409, "STALE", "The plan or dependencies changed. Refresh before continuing.")
const change = z.strictObject({
  version: z.number().int().nonnegative(),
  direction: z.enum(["complete", "undo"]),
})
type Sources = {
  graph: (id: string) => Promise<Graph>
  replace: (id: string, graph: Graph) => Promise<boolean>
  pipelines: (id: string) => Promise<Monitor[]>
  review: (projectId: string, id: string) => Promise<Evidence | undefined>
}
export function recovery(workspaceId: string, sources: Sources) {
  const get = async (_id: string) => {
    const plan = await Plans.findOne({ workspaceId, _id }, "-workspaceId").lean()
    if (!plan) throw unavailable()
    return plan
  }
  return {
    get,
    async dashboard(projectId: string) {
      const graph = await sources.graph(projectId)
      const plans = await Plans.find(
        { workspaceId, projectId },
        "pipelineName pipelineId createdAt progress version graphRevision diagnosis incident.kind incident.runId",
      )
        .sort({ createdAt: -1 })
        .lean()
      return { ...graph, plans }
    },
    async saveGraph(projectId: string, body: unknown) {
      const graph = graphInput.parse(body)
      await sources.graph(projectId)
      const pipelines = await sources.pipelines(projectId)
      topology(
        pipelines.map((p) => p._id),
        graph.edges,
      )
      if (!(await sources.replace(projectId, graph))) throw stale()
    },
    async create(body: unknown) {
      const { projectId, pipelineId, runId, revision, qualityId } = requestPlan.parse(body)
      const graph = await sources.graph(projectId)
      if (revision !== graph.revision) throw stale()
      const pipelines = await sources.pipelines(projectId)
      const run = pipelines.find((p) => p._id === pipelineId)?.runs.find((r) => r.runId === runId)
      const reportId = run?.analysisId
      const review = reportId ? await sources.review(projectId, reportId) : undefined
      const createdAt = new Date()
      const plan = planRecovery(
        pipelines,
        graph.edges,
        pipelineId,
        runId,
        createdAt.getTime(),
        review,
        qualityId
          ? await qualityIncident(
              workspaceId,
              projectId,
              pipelineId,
              runId,
              run?.startedAt,
              qualityId,
            )
          : undefined,
      )
      const { _id } = await Plans.create({
        workspaceId,
        projectId,
        pipelineId,
        ...plan,
        graphRevision: revision,
        createdAt,
        progress: 0,
        version: 0,
      })
      try {
        if ((await sources.graph(projectId)).revision !== revision) throw stale()
      } catch (error) {
        await Plans.deleteOne({ _id, workspaceId })
        throw error
      }
      return { _id }
    },
    async advance(_id: string, body: unknown) {
      const { direction, version } = change.parse(body)
      const plan = await get(_id)
      if (plan.version !== version) throw stale()
      const progress = (plan.progress ?? 0) + (direction === "complete" ? 1 : -1)
      if (progress < 0 || progress > plan.steps.length)
        throw new Failure(409, "STEP", "Checklist boundary reached.")
      const result = await Plans.updateOne(
        { _id, workspaceId, version },
        { $set: { progress }, $inc: { version: 1 } },
      )
      if (!result.matchedCount) throw stale()
    },
    async remove(_id: string) {
      if (!(await Plans.findOneAndDelete({ _id, workspaceId }))) throw unavailable()
    },
  }
}
