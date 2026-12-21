import { useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { useMutation } from "@tanstack/react-query"
import { Activity, Plus, RefreshCw, KeyRound, Trash2 } from "lucide-react"
import { api, useMonitors, date, type Project, type RecordSummary } from "./api.ts"
import { summarize, type Monitor, type Run } from "../../../packages/shared/src/pipelines.ts"
import "./pipelines.css"

type Props = { projects: Project[]; history: RecordSummary[] }
type Action = { path: string; body?: unknown; method?: string }
function duration(run: Run, now: number) {
  const ms = Math.max(
    0,
    (run.status === "running" ? now : Date.parse(run.finishedAt)) - Date.parse(run.startedAt),
  )
  return ms < 1000
    ? ms + " ms"
    : ms < 60000
      ? Math.floor(ms / 1000) + "s"
      : Math.floor(ms / 60000) + "m " + Math.floor((ms / 1000) % 60) + "s"
}
function KeyNotice({ token, close }: { token: string; close: () => void }) {
  const [message, set] = useState("")
  return (
    <section className="key-notice">
      <h3>Save your pipeline key</h3>
      <p>
        This write-only key is shown once. Store it privately as DATASENTINEL_KEY. Anyone with it
        can report runs for this pipeline.
      </p>
      <code>{token}</code>
      <div className="row">
        <button
          onClick={() =>
            navigator.clipboard.writeText(token).then(
              () => set("Copied"),
              () => set("Select and copy the key above."),
            )
          }
        >
          Copy key
        </button>
        <button onClick={close}>Dismiss key</button>
        {message}
      </div>
      <p>
        From the repository root, run <code>npm run example:orders</code> to report a sample order
        rollup.
      </p>
    </section>
  )
}
const tone = (status: string) =>
  (
    ({
      Healthy: "Low",
      Failed: "Critical",
      Overdue: "High",
      "Missed start": "High",
      Running: "running",
      failed: "Critical",
      succeeded: "Low",
      running: "running",
    }) as Record<string, string>
  )[status] ?? "muted"
function RunHistory({
  p,
  history,
  now,
  mutate,
  disabled,
}: {
  p: Monitor
  history: RecordSummary[]
  now: number
  mutate: (action: Action) => void
  disabled: boolean
}) {
  const [filter, set] = useState(""),
    [runId, pick] = useState("")
  const rows = p.runs.filter((r) => !filter || r.status === filter)
  const run = rows.find((r) => r.runId === runId) ?? rows[0]
  const reports = history.filter((r) => r.projectId === p.projectId)
  const linked = reports.find((r) => r._id === run?.analysisId)
  return (
    <div className="run-history">
      <div className="row">
        <h3 className="grow">Run history</h3>
        <select aria-label="Run status" value={filter} onChange={(e) => set(e.target.value)}>
          <option value="">All outcomes</option>
          <option value="failed">Failed</option>
          <option value="running">Running</option>
          <option value="succeeded">Succeeded</option>
        </select>
      </div>
      {!run ? (
        <p>No matching runs.</p>
      ) : (
        <div className="run-split">
          <div className="run-list">
            {rows.map((r) => (
              <button key={r.runId} aria-pressed={r === run} onClick={() => pick(r.runId)}>
                <span className={tone(r.status)}>{r.status}</span>
                <span>{date(r.startedAt)}</span>
                <code>{duration(r, now)}</code>
              </button>
            ))}
          </div>
          <div className="run-detail">
            <small>Run ID</small>
            <code>{run.runId}</code>
            <p>
              Started {date(run.startedAt)} · {duration(run, now)}
            </p>
            {run.status !== "running" && <p>Finished {date(run.finishedAt)}</p>}
            {run.status === "failed" && <pre className="Critical">{run.error}</pre>}
            {run.status === "succeeded" && run.rows !== undefined && (
              <p>{run.rows.toLocaleString()} rows processed</p>
            )}
            <label>
              Related SchemaGuard report
              <select
                disabled={disabled}
                value={run.analysisId ?? ""}
                onChange={(e) =>
                  mutate({
                    path: "/pipelines/" + p._id + "/report",
                    method: "PATCH",
                    body: { runId: run.runId, analysisId: e.target.value || null },
                  })
                }
              >
                <option value="">No report linked</option>
                {run.analysisId && !linked && (
                  <option value={run.analysisId}>Report unavailable</option>
                )}
                {reports.map((r) => (
                  <option key={r._id} value={r._id}>
                    {r.name} · {date(r.createdAt)}
                  </option>
                ))}
              </select>
            </label>
            {linked ? (
              <Link to={"/analyses/" + linked._id}>
                Open review · {linked.summary.breaking} breaking changes →
              </Link>
            ) : (
              <Link to={"/analyses/new?project=" + p.projectId}>Compare schemas →</Link>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
export default function Pipelines({ projects, history }: Props) {
  const [params, setParams] = useSearchParams(),
    project = params.get("project") ?? ""
  const [form, setForm] = useState<Monitor | "new" | null>(null),
    [expanded, expand] = useState(""),
    [token, setToken] = useState("")
  const editing = form === "new" ? null : form
  const list = useMonitors()
  const write = useMutation({
    gcTime: 0,
    mutationFn: ({ path, body, method }: Action) =>
      api<{ token: string; _id?: string } | undefined>(path, body, method),
    onSuccess: async (result, action) => {
      if (
        action.path === "/pipelines" ||
        (action.method === "PATCH" && !action.path.endsWith("/report"))
      )
        setForm(null)
      if (result?.token) setToken(result.token)
      if (result?._id) {
        expand(result._id)
      }
      await list.refetch()
    },
  })
  const now = Date.now()
  const rows = (list.data ?? [])
    .filter((p) => !project || p.projectId === project)
    .map((p) => ({ p, ...summarize(p, now) }))
  const attention = rows.filter((x) => x.missed || x.overdue.length || x.health === "Failed").length
  const count = (status: Run["status"]) =>
    rows.reduce((n, x) => n + x.p.runs.filter((r) => r.status === status).length, 0)
  const pending = write.isPending
  return (
    <div className="monitor">
      <div className="row">
        <div className="grow">
          <h1>Pipeline Monitor</h1>
          <p>Track run outcomes, missed starts and timeouts.</p>
        </div>
        {!!projects.length && (
          <Link className="btn" to={"/recovery" + (project ? "?project=" + project : "")}>
            Plan recovery
          </Link>
        )}
        {!!projects.length && !form && !token && (
          <button className="primary" onClick={() => setForm("new")}>
            <Plus />
            Add pipeline
          </button>
        )}
      </div>
      {token && (
        <KeyNotice
          token={token}
          close={() => {
            setToken("")
            write.reset()
          }}
        />
      )}
      {form && (
        <form
          key={editing?._id ?? "new"}
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            const projectId = editing?.projectId ?? String(f.get("projectId"))
            if (project) setParams({ project: projectId })
            write.mutate({
              path: editing ? "/pipelines/" + editing._id : "/pipelines",
              method: editing ? "PATCH" : "POST",
              body: {
                projectId,
                name: f.get("name"),
                intervalMinutes: Number(f.get("interval")),
                timeoutMinutes: Number(f.get("timeout")),
              },
            })
          }}
        >
          <h3>{editing ? "Edit pipeline" : "Register a pipeline"}</h3>
          <div className="tiles">
            <label>
              Project
              <select
                required
                name="projectId"
                disabled={!!editing}
                defaultValue={editing?.projectId || project || projects[0]?._id}
              >
                {projects.map((x) => (
                  <option key={x._id} value={x._id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Pipeline name
              <input
                required
                maxLength={80}
                name="name"
                defaultValue={editing?.name}
                placeholder="Daily order rollup"
              />
            </label>
          </div>
          <div className="tiles">
            <label>
              Expected start interval (minutes)
              <input
                name="interval"
                type="number"
                required
                min={1}
                max={525600}
                defaultValue={editing?.intervalMinutes ?? 1440}
              />
            </label>
            <label>
              Maximum runtime (minutes)
              <input
                name="timeout"
                required
                min={1}
                max={525600}
                defaultValue={editing?.timeoutMinutes ?? 60}
                type="number"
              />
            </label>
          </div>
          <div className="row">
            <button className="primary" disabled={pending}>
              {editing ? "Save changes" : "Create pipeline"}
            </button>
            <button
              type="button"
              onClick={() => {
                write.reset()
                setForm(null)
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      {write.error && <p role="alert">{write.error.message}</p>}
      {list.error && <p role="alert">Refresh failed. {list.error.message}</p>}
      <div className="row tools">
        <select
          value={project}
          aria-label="Filter project"
          onChange={(e) => setParams(e.target.value ? { project: e.target.value } : {})}
        >
          <option value="">All projects</option>
          {projects.map((x) => (
            <option key={x._id} value={x._id}>
              {x.name}
            </option>
          ))}
        </select>
        <span className="muted ml-auto">Refreshes every 15s</span>
        <button disabled={list.isFetching} onClick={() => list.refetch()}>
          <RefreshCw />
          Refresh
        </button>
      </div>
      {list.isPending ? (
        <p>Loading runs…</p>
      ) : !rows.length && !form && !list.error ? (
        <section>
          <Activity />
          <h2>Connect your first job</h2>
          <p>
            Register a pipeline, save its key and report the start and finish of each run.
            Monitoring never starts a job for you.
          </p>
          {!projects.length && <Link to="/projects?create=1">Create a project →</Link>}
        </section>
      ) : null}
      {!!rows.length && (
        <>
          <div className="tiles">
            {[
              ["Pipelines", rows.length],
              ["Need attention", attention],
              ["Running", count("running")],
              ["Failed runs", count("failed")],
            ].map(([name, n]) => (
              <section key={name}>
                <small>{name}</small>
                <h2>{n}</h2>
              </section>
            ))}
          </div>
          <p>
            Showing up to 50 completed runs per pipeline and all active runs. Success rates exclude
            active runs.
          </p>
        </>
      )}
      {rows.map(({ p, health, successRate, dueAt, missed, overdue }) => (
        <section key={p._id}>
          <div className="row">
            <div className="grow">
              <small>{projects.find((x) => x._id === p.projectId)?.name}</small>
              <h2>{p.name}</h2>
            </div>
            <b className={tone(health)}>{health}</b>
          </div>
          <div className="row">
            <div className="ticks grow" aria-label="Run outcomes, oldest first">
              {[...p.runs].reverse().map((r) => (
                <i
                  key={r.runId}
                  className={tone(r.status)}
                  title={r.status + " · " + date(r.startedAt)}
                />
              ))}
            </div>
            <b>{successRate === null ? "No completed runs" : successRate + "% succeeded"}</b>
          </div>
          <p>
            Every {p.intervalMinutes} min · Timeout {p.timeoutMinutes} min ·{" "}
            {missed ? "Start missed" : "Next start due"} {date(new Date(dueAt).toISOString())}
          </p>
          {!!overdue.length && <p className="High">{overdue.length} active past timeout</p>}
          <div className="row">
            <button onClick={() => expand(expanded === p._id ? "" : p._id)}>
              {expanded === p._id ? "Hide runs" : "View runs"} ({p.runs.length})
            </button>
            <button
              disabled={pending || !!form || !!token}
              onClick={() => {
                setForm(p)
                window.scrollTo(0, 0)
              }}
            >
              Edit pipeline
            </button>
            <button
              disabled={pending || !!token || !!form}
              onClick={() =>
                confirm("Revoke the existing key immediately?") &&
                write.mutate({ path: "/pipelines/" + p._id + "/key", body: {} })
              }
            >
              <KeyRound />
              Rotate key
            </button>
            <button
              disabled={pending || !!form || !!token}
              aria-label={"Delete " + p.name}
              onClick={() => {
                if (confirm("Delete " + p.name + ", its history and key?")) {
                  setToken("")
                  write.mutate({ path: "/pipelines/" + p._id, method: "DELETE" })
                }
              }}
            >
              <Trash2 />
            </button>
          </div>
          {expanded === p._id && (
            <RunHistory
              p={p}
              now={now}
              history={history}
              mutate={write.mutate}
              disabled={pending}
            />
          )}
        </section>
      ))}
    </div>
  )
}
