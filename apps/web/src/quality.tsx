import { useState } from "react"
import { useQuery, useMutation } from "@tanstack/react-query"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { ClipboardCheck, Download, ArrowLeft } from "lucide-react"
import { api, date, type Project, downloadJson } from "./api.ts"
import { Editor, Profiles, describeRule } from "./checks.tsx"
import type { QualityReport, QualitySummary } from "../../../packages/shared/src/quality.ts"
import "./quality.css"

function Status({ value }: { value: string }) {
  return (
    <strong className={value === "Fail" ? "Critical" : value === "Pass" ? "Low" : "High"}>
      {value}
    </strong>
  )
}
function Report({ r, back, reuse }: { r: QualityReport; back: () => void; reuse: () => void }) {
  const navigate = useNavigate()
  const { projectId, _id } = r
  const action = useMutation({
    mutationFn: async (kind: "delete" | "plan") => {
      if (kind === "delete") {
        await api("/quality/" + _id, undefined, "DELETE")
        return
      }
      const { revision } = await api<{ revision: number }>("/projects/" + projectId + "/recovery")
      return api<{ _id: string }>("/plans", { projectId, revision, ...r.link, qualityId: _id })
    },
    onSuccess: (plan) =>
      plan ? navigate("/recovery?project=" + projectId + "&plan=" + plan._id) : back(),
  })
  return (
    <>
      <div className="row">
        <button onClick={back}>
          <ArrowLeft />
          All reports
        </button>
        <button className="ml-auto" onClick={() => downloadJson("quality-" + _id, r)}>
          <Download />
          Export JSON
        </button>
        <button
          disabled={action.isPending}
          onClick={() => {
            if (confirm("Delete this report? Saved recovery plans keep their summaries."))
              action.mutate("delete")
          }}
        >
          Delete report
        </button>
      </div>
      <section>
        <div className="row">
          <div className="grow">
            <small>{date(r.createdAt)}</small>
            <h2>{r.name}</h2>
            {r.link && (
              <p>
                {r.pipelineName} · {r.link.runId}
              </p>
            )}
          </div>
          <button onClick={reuse}>Reuse rules</button>
          {r.link && r.status === "Fail" && (
            <button
              className="primary"
              disabled={action.isPending}
              onClick={() => action.mutate("plan")}
            >
              Create recovery plan
            </button>
          )}
        </div>
        {action.error && <p role="alert">{action.error.message}</p>}
        <div className="quality-stats">
          <div>
            Outcome
            <Status value={r.status} />
          </div>
          <div>
            Records<strong>{r.rows}</strong>
          </div>
          <div>
            Affected records<strong>{r.affected}</strong>
          </div>
          <div>
            Passing checks
            <strong>
              {r.checks.filter((c) => c.status === "Pass").length} / {r.checks.length}
            </strong>
          </div>
        </div>
      </section>
      <section>
        <h2>Check results</h2>
        <p>
          Record numbers start at 1 after the header. Each failed check lists up to 10 examples.
        </p>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {["Column", "Rule", "Result", "Checked", "Failed", "Record numbers"].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.checks.map((c) => (
                <tr key={c.rule.column + ":" + c.rule.kind}>
                  <td>{c.rule.column}</td>
                  <td>{describeRule(c.rule)}</td>
                  <td>
                    <Status value={c.status} />
                  </td>
                  <td>{c.checked}</td>
                  <td>{c.failed}</td>
                  <td>{c.records.join(", ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {r.affected > 0 && (
          <p>
            Review the flagged records in the source file. Correct the batch and reuse these rules
            to verify the changes.
          </p>
        )}
        {r.checks.some((c) => !c.checked) && (
          <p>
            No values means the column was blank throughout. Add a Required rule if blanks should
            fail.
          </p>
        )}
      </section>
      <section>
        <h2>Column profile</h2>
        <Profiles result={r} />
      </section>
    </>
  )
}
function History({ project, open }: { project: string; open: (id: string) => void }) {
  const [limit, show] = useState(5)
  const list = useQuery({
    queryKey: ["quality", project],
    queryFn: () => api<QualitySummary[]>("/projects/" + project + "/quality"),
  })
  return (
    <section>
      <h2>Report history</h2>
      {list.error && <p role="alert">{list.error.message}</p>}
      {list.isPending && "Loading…"}
      {list.data?.length === 0 && <p>Run your first checks below to save a report.</p>}
      {list.data?.slice(0, limit).map((r) => (
        <div key={r._id} className="row">
          <div className="grow">
            <strong>{r.name}</strong>
            <p>
              {date(r.createdAt)} · {r.affected} of {r.rows} affected{" "}
              {r.link && " · " + r.pipelineName + " / " + r.link.runId}
            </p>
          </div>
          <Status value={r.status} />
          <button onClick={() => open(r._id)}>Open report</button>
        </div>
      ))}
      {list.data && list.data.length > limit && (
        <button onClick={() => show(limit + 10)}>More reports</button>
      )}
    </section>
  )
}
export default function Quality({ projects }: { projects: Project[] }) {
  const [params, set] = useSearchParams()
  const project = projects.find((p) => p._id === params.get("project"))?._id ?? projects[0]?._id
  const id = params.get("report") || params.get("reuse")
  const query = useQuery({
    queryKey: ["qualityReport", id],
    enabled: !!id,
    queryFn: () => api<QualityReport>("/quality/" + id),
  })
  const open = (report: string) => {
    set({ project, report })
    window.scrollTo(0, 0)
  }
  const back = () => set({ project })
  return (
    <div className="quality">
      <div className="row">
        <div className="grow">
          <h1>Data Quality</h1>
          <p>Check CSV records before releasing a batch.</p>
        </div>
        {project && (
          <select
            aria-label="Quality project"
            value={project}
            onChange={(e) => set({ project: e.target.value })}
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
          <h2>Create a project to save your reports</h2>
          <Link className="btn" to="/projects?create=1">
            Create project
          </Link>
        </section>
      ) : id ? (
        query.isPending ? (
          "Loading report…"
        ) : query.error || query.data.projectId !== project ? (
          <section>
            <p role="alert">Report unavailable in this project.</p>
            <button onClick={back}>All reports</button>
          </section>
        ) : params.has("report") ? (
          <Report key={id} r={query.data} back={back} reuse={() => set({ project, reuse: id })} />
        ) : (
          <>
            <button onClick={back}>All reports</button>
            <Editor key={id} project={project} seed={query.data} open={open} />
          </>
        )
      ) : (
        <>
          <History key={project} project={project} open={open} />
          <div className="row">
            <ClipboardCheck />
            <h2>New check</h2>
          </div>
          <Editor key={project} project={project} open={open} />
        </>
      )}
    </div>
  )
}
