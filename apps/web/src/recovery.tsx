import { useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { useMutation, useQuery } from "@tanstack/react-query"
import { ArrowRight, RefreshCw, Plus, Trash2 } from "lucide-react"
import { api, date, useMonitors, type Project } from "./api.ts"
import {
  incidents,
  type Edge,
  type Graph,
  type Plan,
} from "../../../packages/shared/src/recovery.ts"
import type { Monitor } from "../../../packages/shared/src/pipelines.ts"
import PlanView from "./plan.tsx"
import "./recovery.css"
type Board = Graph & { plans: Pick<Plan, "_id" | "pipelineName" | "diagnosis" | "createdAt">[] }

function Dependencies({
  monitors,
  graph,
  save,
  pending,
}: {
  monitors: Monitor[]
  graph: Graph
  save: (edges: Edge[]) => void
  pending: boolean
}) {
  const name = (id: string) => monitors.find((m) => m._id === id)?.name ?? "Removed pipeline"
  return (
    <section>
      <h2>Pipeline dependencies</h2>
      <p>Choose which pipeline supplies data to a consumer. Each change affects future plans.</p>
      {monitors.length >= 2 ? (
        <form
          className="row edge-form"
          onSubmit={(e) => {
            e.preventDefault()
            const values = new FormData(e.currentTarget)
            save([
              ...graph.edges,
              { source: String(values.get("source")), target: String(values.get("target")) },
            ])
          }}
        >
          {(["source", "target"] as const).map((key, i) => (
            <label className="grow" key={key}>
              {i ? "Downstream consumer" : "Upstream source"}
              <select name={key} required defaultValue={monitors[i]._id}>
                {monitors.map((m) => (
                  <option key={m._id} value={m._id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <button disabled={pending}>
            <Plus />
            Add dependency
          </button>
        </form>
      ) : (
        <Link to={"/pipelines"}>Register at least two pipelines to connect them →</Link>
      )}
      {graph.edges.map((e, i) => (
        <div className="row" key={e.source + e.target}>
          <b>{name(e.source)}</b>
          <ArrowRight />
          <span className="grow">{name(e.target)}</span>
          <button disabled={pending} onClick={() => save(graph.edges.filter((_, j) => i !== j))}>
            <Trash2 />
            Remove
          </button>
        </div>
      ))}
    </section>
  )
}

export default function Recovery({ projects }: { projects: Project[] }) {
  const [params, set] = useSearchParams()
  const project = params.get("project") ?? projects[0]?._id ?? ""
  const plan = params.get("plan")
  const [tab, select] = useState("Incidents")
  const list = useMonitors()
  const board = useQuery({
    queryKey: ["recovery", project],
    queryFn: () => api<Board>("/projects/" + project + "/recovery"),
    enabled: !!project,
  })
  const refresh = async () => {
    await Promise.all([board.refetch(), list.refetch()])
  }
  const write = useMutation({
    mutationFn: async (input: { edges: Edge[] } | { pipelineId: string; runId: string | null }) => {
      const revision = board.data?.revision
      if ("edges" in input)
        return api<undefined>(
          "/projects/" + project + "/dependencies",
          { ...input, revision },
          "PATCH",
        )
      return api<{ _id: string }>("/plans", { ...input, projectId: project, revision })
    },
    onSuccess: async (saved) => {
      if (saved) set({ project, plan: saved._id })
      await board.refetch()
    },
  })
  const monitors = list.data?.filter((m) => m.projectId === project) ?? []
  const now = Date.now()
  const items = monitors
    .flatMap((m) => incidents(m, now).map((event) => ({ event, m })))
    .sort((a, b) => b.event.time.localeCompare(a.event.time))
  const graph = board.data
  const error = write.error ?? list.error ?? board.error
  const pending = write.isPending
  return (
    <div className="recovery">
      <div className="row">
        <div className="grow">
          <h1>Recovery Planner</h1>
          <p>Investigate an incident and plan a manual recovery.</p>
        </div>
        {projects.length > 0 && (
          <select
            aria-label="Recovery project"
            disabled={pending}
            value={project}
            onChange={(e) => {
              write.reset()
              set({ project: e.target.value })
              select("Incidents")
            }}
          >
            {projects.map((p) => (
              <option key={p._id} value={p._id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {!project ? (
        <section>
          <h2>Start with a monitored pipeline</h2>
          <Link to="/pipelines">Open Pipeline Monitor →</Link>
        </section>
      ) : (
        <>
          {error && (
            <div role="alert">
              {error.message}{" "}
              <button
                onClick={() => {
                  write.reset()
                  void refresh()
                }}
              >
                Refresh data
              </button>
            </div>
          )}
          {!graph || !list.data ? (
            !error && <p>Loading project…</p>
          ) : plan ? (
            <PlanView
              key={plan}
              project={project}
              id={plan}
              revision={graph.revision}
              back={() => {
                set({ project })
                select("Saved plans")
                void refresh()
              }}
            />
          ) : (
            <>
              <div className="tabs">
                {[
                  ["Incidents", items.length],
                  ["Dependencies", graph.edges.length],
                  ["Saved plans", graph.plans.length],
                ].map(([name, count]) => (
                  <button
                    className={tab === name ? "active" : ""}
                    key={name}
                    onClick={() => {
                      write.reset()
                      select(String(name))
                    }}
                  >
                    {name} ({count})
                  </button>
                ))}
              </div>
              {tab === "Dependencies" ? (
                <Dependencies
                  monitors={monitors}
                  graph={graph}
                  pending={pending}
                  save={(edges) => write.mutate({ edges })}
                />
              ) : tab === "Saved plans" ? (
                <section>
                  {!graph.plans.length && <p>No plans saved yet.</p>}
                  {graph.plans.map((p) => (
                    <div className="row" key={p._id}>
                      <div className="grow">
                        <b>{p.pipelineName}</b>
                        <p>
                          {p.diagnosis} · {date(p.createdAt)}
                        </p>
                      </div>
                      <button onClick={() => set({ project, plan: p._id })}>Open plan</button>
                    </div>
                  ))}
                </section>
              ) : (
                <>
                  <div className="row">
                    <p className="grow">
                      Includes retained failures, overdue runs and missed starts. Check dependencies
                      before creating a plan.
                    </p>
                    <button onClick={() => void refresh()}>
                      <RefreshCw />
                      Refresh
                    </button>
                  </div>
                  {!items.length && (
                    <section>
                      <h2>
                        {monitors.length
                          ? "No incidents in retained runs"
                          : "No pipelines in this project"}
                      </h2>
                      <Link to={"/pipelines?project=" + project}>Open Pipeline Monitor →</Link>
                    </section>
                  )}
                  {items.map(({ event, m }) => (
                    <section key={JSON.stringify([m._id, event.runId])}>
                      <div className="row">
                        <div className="grow">
                          <small className={event.kind === "Failed" ? "Critical" : "High"}>
                            {event.kind}
                          </small>
                          <h2>{m.name}</h2>
                          <p>
                            {date(event.time)} · {event.runId ?? "Expected start"}
                          </p>
                        </div>
                        <button
                          className="primary"
                          disabled={pending}
                          onClick={() => write.mutate({ pipelineId: m._id, runId: event.runId })}
                        >
                          Create plan <ArrowRight />
                        </button>
                      </div>
                      <pre>{event.detail}</pre>
                    </section>
                  ))}
                </>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}
