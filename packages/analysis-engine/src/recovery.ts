import { summarize, type Monitor } from "../../shared/src/pipelines.ts"
import {
  incidents,
  type Edge,
  type Evidence,
  type Incident,
  type PlanBody,
  type RecoveryStep,
} from "../../shared/src/recovery.ts"
import { PlanningError, topology } from "./topology.ts"
function diagnose(event: Incident): [string, string] {
  if (event.kind === "Quality failure")
    return [
      "Invalid output records",
      "Hold this batch and downstream deliveries. Inspect the flagged records, correct the source or transformation, then rerun the same quality checks before release.",
    ]
  if (event.kind === "Missed start")
    return [
      "Scheduling or reporting gap",
      "Check scheduler pauses, timezone, last trigger and event delivery. Confirm that no worker started before scheduling a backfill.",
    ]
  if (event.kind === "Overdue")
    return [
      "Runtime exceeded",
      "Inspect progress, locks and worker heartbeats. Confirm the original job has stopped or completed before any retry.",
    ]
  const message = event.detail
  if (
    /missing column|column .*does not exist|unknown column|schema mismatch|undefined column|relation .*does not exist/i.test(
      message,
    )
  )
    return [
      "Schema mismatch",
      "Compare the deployed definition with consumer SQL. Restore compatibility or migrate affected readers and revalidate contracts.",
    ]
  if (
    /permission denied|unauthori[sz]ed|forbidden|access denied|authentication failed/i.test(message)
  )
    return [
      "Access failure",
      "Verify the service identity, credential validity and minimum required permissions. Test access before retrying.",
    ]
  if (/duplicate key|unique constraint|foreign key|not.null constraint/i.test(message))
    return [
      "Constraint violation",
      "Isolate rejected records. Reconcile keys and duplicates against committed output before replay.",
    ]
  if (/timeout|timed out|econnreset|connection refused|503|429/i.test(message))
    return [
      "Service interruption",
      "Check upstream availability and throttling. Respect the retry window and confirm whether the previous write committed.",
    ]
  if (/invalid json|file access|file not found|enoent|parse error|malformed/i.test(message))
    return [
      "Input or format problem",
      "Verify the expected partition, file access and format. Validate a sample before replaying the batch.",
    ]
  return [
    "Unclassified failure",
    "Inspect the first error in the scheduler logs and verify the failed task, inputs and last good checkpoint before choosing a fix.",
  ]
}
export function planRecovery(
  pipelines: Monitor[],
  edges: Edge[],
  root: string,
  runId: string | null,
  now: number,
  review?: Evidence,
  qualityEvent?: Incident,
): PlanBody {
  const byId = new Map(pipelines.map((p) => [p._id, p]))
  const selected = byId.get(root)
  const incident =
    selected && (qualityEvent ?? incidents(selected, now).find((i) => i.runId === runId))
  if (!incident) throw new PlanningError("Incident unavailable. Refresh pipeline status.")
  const { parents, stages } = topology([...byId.keys()], edges, root)
  const impact = pipelines
    .filter((p) => stages.has(p._id))
    .map((p) => ({
      id: p._id,
      name: p.name,
      stage: stages.get(p._id) ?? 0,
      health: summarize(p, now).health,
      active: p.runs.some((r) => r.status === "running"),
      parents: [...(parents.get(p._id) ?? [])].map((id) => byId.get(id)?.name ?? id),
    }))
    .sort((a, b) => a.stage - b.stage || a.name.localeCompare(b.name))
  const [diagnosis, advice] = diagnose(incident)
  const warnings: string[] = []
  if (!edges.length)
    warnings.push("No dependencies declared. Check consumers outside this project before release.")
  if (incident.analysisId && !review)
    warnings.push("Linked schema review unavailable. Obtain a fresh comparison.")
  if (selected.runs.some((r) => r.status === "succeeded" && r.startedAt >= incident.time))
    warnings.push("A later run succeeded. Check whether it already covered the affected partition.")
  const steps: RecoveryStep[] = [
    {
      title: "Contain the affected window",
      instruction:
        "Identify the batch and last good checkpoint. Hold publication of suspect results and coordinate with affected owners.",
    },
    { title: "Investigate the failure", instruction: advice },
  ]
  if (incident.analysisId)
    steps.push({
      title: "Check the linked schema review",
      instruction: review
        ? "Verify whether the reviewed version was deployed. Resolve relevant findings before retrying. The link alone cannot establish cause."
        : "Recreate the missing report and review compatibility before continuing.",
    })
  for (const p of impact) {
    if (p.active) warnings.push(p.name + " has active work. Confirm its outcome before replay.")
    const upstream = p.parents.length ? "Verify inputs from " + p.parents.join(", ") + ". " : ""
    steps.push({
      title: (p.stage ? "Validate downstream output · " : "Recover source · ") + p.name,
      instruction:
        upstream +
        (p.active ? "Wait for active work to settle. " : "") +
        "Check the affected partition and partial writes. Only rerun missing or invalid output after confirming replay is idempotent. Compare counts and freshness against the source.",
    })
  }
  steps.push({
    title: "Release and verify",
    instruction:
      "Check consumer freshness, reconcile totals and confirm downstream owners are ready before resuming publication. Record the outcome in the incident log.",
  })
  return { pipelineName: selected.name, incident, diagnosis, impact, steps, warnings, review }
}
