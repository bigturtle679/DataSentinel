import { useQuery, useMutation } from "@tanstack/react-query"
import { Link } from "react-router-dom"
import { ArrowLeft, Download, Check, Undo2, Trash2 } from "lucide-react"
import { api, date } from "./api.ts"
import type { Plan } from "../../../packages/shared/src/recovery.ts"

function download(plan: Plan) {
  const link = document.createElement("a")
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(plan, null, 2)], { type: "application/json" }),
  )
  link.download = "recovery-" + plan._id + ".json"
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}
export default function PlanView({
  project,
  id,
  revision,
  back,
}: {
  project: string
  id: string
  revision: number
  back: () => void
}) {
  const path = "/plans/" + id
  const query = useQuery({ queryKey: ["plan", id], queryFn: () => api<Plan>(path) })
  const p = query.data
  const edit = useMutation({
    mutationFn: (direction: "complete" | "undo" | "delete") =>
      direction === "delete"
        ? api(path, undefined, "DELETE")
        : api(path, { direction, version: p?.version }, "PATCH"),
    onSuccess: async (_, direction) => {
      if (direction === "delete") back()
      else await query.refetch()
    },
  })
  const pending = edit.isPending || query.isFetching
  return (
    <>
      <div className="row">
        <button onClick={back}>
          <ArrowLeft />
          All plans
        </button>
        {p && p.projectId === project && (
          <>
            <button className="ml-auto" onClick={() => download(p)}>
              <Download />
              Export plan
            </button>
            <button
              disabled={pending}
              onClick={() => confirm("Delete this saved recovery plan?") && edit.mutate("delete")}
            >
              <Trash2 />
              Delete plan
            </button>
          </>
        )}
      </div>
      {!p || p.projectId !== project ? (
        <p>{query.isLoading ? "Loading plan…" : "Plan unavailable in this project."}</p>
      ) : (
        <>
          <section>
            <small>
              {p.incident.kind} · {date(p.createdAt)}
            </small>
            <h2>{p.pipelineName}</h2>
            <p>
              {p.incident.runId ?? "Expected start"} · {date(p.incident.time)}
            </p>
            <pre>{p.incident.detail}</pre>
            {p.incident.qualityId && (
              <Link
                className="btn"
                to={"/quality?project=" + project + "&report=" + p.incident.qualityId}
              >
                View quality report
              </Link>
            )}
            <h3>Possible cause · {p.diagnosis}</h3>
            <p>
              Based on the recorded event. Verify the cause and current job state before acting.
            </p>
            {p.review && (
              <p>
                <Link to={"/analyses/" + p.review.id}>{p.review.name} ↗</Link> · {p.review.breaking}{" "}
                breaking changes · {p.review.violations} contract violations · {p.review.verdict}
              </p>
            )}
            {revision !== p.graphRevision && (
              <p className="High">
                Dependencies changed since this snapshot. Create a new plan to include updates.
              </p>
            )}
            {p.warnings.map((w) => (
              <p className="High" key={w}>
                {w}
              </p>
            ))}
          </section>
          <div className="recovery-grid">
            <section>
              <small>Potential impact</small>
              <h2>{p.impact.length - 1} downstream</h2>
              {p.impact.map((x) => (
                <div className="impact" key={x.id}>
                  <b>
                    {x.stage ? "Stage " + x.stage : "Source"} · {x.name}
                  </b>
                  <p>{x.health} at planning time</p>
                  {!!x.parents.length && <p>Inputs · {x.parents.join(", ")}</p>}
                </div>
              ))}
            </section>
            <section>
              <small>Manual checklist</small>
              <h2>
                {p.progress} of {p.steps.length} complete
              </h2>
              <progress max={p.steps.length} value={p.progress} />
              <p>Checking a step only records your progress. No jobs are executed.</p>
              {(edit.error || query.error) && (
                <div role="alert">
                  {edit.error?.message ?? query.error?.message}
                  <button
                    onClick={() => {
                      edit.reset()
                      void query.refetch()
                    }}
                  >
                    Reload plan
                  </button>
                </div>
              )}
              {p.progress > 0 && (
                <button disabled={pending} onClick={() => edit.mutate("undo")}>
                  <Undo2 />
                  Undo last step
                </button>
              )}
              {p.steps.map((s, i) => (
                <div className={"task " + (i === p.progress ? "current" : "")} key={i}>
                  <h3>
                    {i < p.progress ? "✓ " : i + 1 + ". "}
                    {s.title}
                  </h3>
                  <p>{s.instruction}</p>
                  {i === p.progress && (
                    <button
                      className="primary"
                      disabled={pending}
                      onClick={() => edit.mutate("complete")}
                    >
                      <Check />
                      Mark complete
                    </button>
                  )}
                </div>
              ))}
            </section>
          </div>
        </>
      )}
    </>
  )
}
