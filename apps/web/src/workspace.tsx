import { useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { useForm } from "react-hook-form"
import {
  Play,
  Plus,
  ArrowRight,
  GitCompare,
  FileSearch,
  Network,
  Trash2,
  Pencil,
  Folder,
  Copy,
  Download,
} from "lucide-react"
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts"
import { date, matches, useWrite, root, type Project, type RecordSummary } from "./api.ts"
type Props = { projects: Project[]; history: RecordSummary[] }
const risks = ["No detected risk", "Low", "Moderate", "High", "Critical"]
export function ExportButton({ id }: { id: string }) {
  const [error, set] = useState("")
  return (
    <>
      <button
        title="Export JSON"
        onClick={async () => {
          try {
            set("")
            const r = await fetch(root + "/analyses/" + id + "/export?format=json")
            if (!r.ok) throw Error()
            const a = document.createElement("a")
            a.href = URL.createObjectURL(await r.blob())
            a.download = "datasentinel-" + id + ".json"
            a.click()
            setTimeout(() => URL.revokeObjectURL(a.href), 5000)
          } catch {
            set("Export failed. Retry.")
          }
        }}
      >
        <Download /> JSON
      </button>
      {error && <span role="alert">{error}</span>}
    </>
  )
}
function Records({ rows, actions = false }: { rows: RecordSummary[]; actions?: boolean }) {
  const write = useWrite()
  return (
    <section>
      {!rows.length && <p>No analyses found.</p>}
      {rows.map((r) => (
        <div className="row" key={r._id}>
          <span className={"score " + r.summary.category}>{r.summary.risk}</span>
          <div className="grow">
            <Link to={"/analyses/" + r._id}>{r.name}</Link>
            <p>
              {r.projectName} · {date(r.createdAt)}
            </p>
          </div>
          <span>{r.summary.complete ? r.summary.category : "Incomplete"}</span>
          {actions ? (
            <>
              <Link className="btn" to={"/analyses/new?copy=" + r._id}>
                <Copy /> Duplicate
              </Link>
              <ExportButton id={r._id} />
              <button
                title="Delete analysis"
                onClick={() =>
                  confirm("Delete " + r.name + "?") &&
                  write.mutate({ path: "/analyses/" + r._id, method: "DELETE" })
                }
              >
                <Trash2 />
              </button>
            </>
          ) : (
            <ArrowRight />
          )}
        </div>
      ))}
      {write.error && <p role="alert">{write.error.message}</p>}
    </section>
  )
}
export function Overview({ projects, history }: Props) {
  const demo = useWrite(),
    empty = !projects.length
  const run = (
    <button disabled={demo.isPending} onClick={() => demo.mutate({ path: "/demo", body: {} })}>
      <Play />
      {demo.isPending ? "Analyzing…" : empty ? "Run Demo Analysis" : "Load Demo Project"}
    </button>
  )
  return (
    <>
      <div className="row">
        <h1 className="grow">Overview</h1>
        {!empty && run}
        <Link className="btn primary" to="/analyses/new">
          <Plus />
          New Analysis
        </Link>
      </div>
      {demo.error && <p role="alert">{demo.error.message}</p>}
      {empty ? (
        <>
          <section className="hero">
            <div>
              <small>SchemaGuard</small>
              <h2>Detect breaking changes before they break your data pipelines.</h2>
              <p>
                Compare two PostgreSQL schemas and see which queries and data contracts need
                attention.
              </p>
              <div className="row">
                <Link className="btn primary" to="/projects?create=1">
                  <Plus />
                  Create Project
                </Link>
                {run}
              </div>
            </div>
            <div className="preview">
              <b>customers</b>
              <code> id INTEGER PK</code>
              <code className="Critical">− name TEXT</code>
              <code className="Low">+ full_name TEXT</code>
              <code> email VARCHAR</code>
            </div>
          </section>
          <h2>How it works</h2>
          <div className="tiles">
            {[
              [GitCompare, "Compare schemas", "Paste or upload two CREATE TABLE snapshots."],
              [Network, "Map dependencies", "Add consumer queries and JSON contracts."],
              [FileSearch, "Review impact", "Inspect risk, migration steps and affected queries."],
            ].map(([Icon, title, text]) => (
              <section key={String(title)}>
                <Icon />
                <h3>{String(title)}</h3>
                <p>{String(text)}</p>
              </section>
            ))}
          </div>
          <p>Try Northstar Commerce to explore a complete e-commerce migration.</p>
        </>
      ) : (
        <>
          <div className="tiles">
            {[
              ["Projects", projects.length],
              ["Analyses", history.length],
              ["With breaking changes", history.filter((h) => h.summary.breaking).length],
              ["Critical findings", history.reduce((n, h) => n + h.summary.counts.CRITICAL, 0)],
            ].map(([k, v]) => (
              <section key={k}>
                {k}
                <h1>{v}</h1>
              </section>
            ))}
          </div>
          <h2>Recent analyses</h2>
          <Records rows={history.slice(0, 5)} />
          <div className="tiles">
            <section>
              <h3>Recent projects</h3>
              {projects.slice(0, 5).map((p) => (
                <Link className="row" to={"/history?project=" + p._id} key={p._id}>
                  <Folder />
                  {p.name}
                </Link>
              ))}
            </section>
            {history.length > 1 && (
              <section>
                <h3>Risk distribution</h3>
                <ResponsiveContainer height={180}>
                  <BarChart
                    data={risks.map((category) => ({
                      category: category === "No detected risk" ? "None" : category,
                      count: history.filter((h) => h.summary.category === category).length,
                    }))}
                  >
                    <XAxis dataKey="category" tick={{ fill: "#adbed3", fontSize: 11 }} />
                    <YAxis width={25} allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#2dd4bf" />
                  </BarChart>
                </ResponsiveContainer>
              </section>
            )}
          </div>
        </>
      )}
    </>
  )
}
export function ProjectForm({ current, done }: { current?: Project; done: (id?: string) => void }) {
  const { register, handleSubmit } = useForm<{ name: string; description: string }>({
    defaultValues: { name: current?.name, description: current?.description },
  })
  const write = useWrite()
  return (
    <form
      onSubmit={handleSubmit((body) =>
        write.mutate(
          {
            path: "/projects" + (current ? "/" + current._id : ""),
            method: current ? "PATCH" : "POST",
            body,
          },
          { onSuccess: (p) => done(p?._id) },
        ),
      )}
    >
      <h3>{current ? "Edit" : "Create"} project</h3>
      <label>
        Project name
        <input required maxLength={80} {...register("name")} />
      </label>
      <label>
        Description
        <textarea maxLength={500} {...register("description")} />
      </label>
      {write.error && <p role="alert">{write.error.message}</p>}
      <div className="row">
        <button className="primary" disabled={write.isPending}>
          Save project
        </button>
        <button type="button" onClick={() => done()}>
          Cancel
        </button>
      </div>
    </form>
  )
}
export function Projects({ projects, history }: Props) {
  const [params, setParams] = useSearchParams(),
    [q, search] = useState(""),
    [edit, set] = useState<Project>()
  const write = useWrite()
  const rows = projects.filter((p) => matches(p.name, q))
  return (
    <>
      <div className="row">
        <h1 className="grow">Projects</h1>
        <button
          className="primary"
          onClick={() => {
            set(undefined)
            setParams({ create: "1" })
          }}
        >
          <Plus />
          Create Project
        </button>
      </div>
      {(edit || params.has("create")) && (
        <ProjectForm
          key={edit?._id ?? "new"}
          current={edit}
          done={() => {
            set(undefined)
            setParams({})
          }}
        />
      )}
      <input placeholder="Search projects" value={q} onChange={(e) => search(e.target.value)} />
      {write.error && <p role="alert">{write.error.message}</p>}
      {!rows.length && <p>No projects found.</p>}
      {rows.map((p) => (
        <section key={p._id}>
          <div className="row">
            <h3 className="grow">{p.name}</h3>
            <button
              onClick={() => {
                set(p)
                window.scrollTo(0, 0)
              }}
            >
              <Pencil />
              Edit
            </button>
            <button
              title="Delete project"
              onClick={() =>
                confirm(
                  "Delete " +
                    p.name +
                    " and all its analyses, pipelines, quality reports, recovery plans and run history?",
                ) && write.mutate({ path: "/projects/" + p._id, method: "DELETE" })
              }
            >
              <Trash2 />
            </button>
          </div>
          <p>{p.description}</p>
          <p>
            PostgreSQL · Created {date(p.createdAt)} · Updated {date(p.updatedAt)}
          </p>
          <div className="row">
            <Link to={"/history?project=" + p._id}>
              View analyses ({history.filter((h) => h.projectId === p._id).length})
            </Link>
            <Link className="btn" to={"/pipelines?project=" + p._id}>
              Pipelines
            </Link>
            <Link className="btn" to={"/analyses/new?project=" + p._id}>
              New Analysis
            </Link>
          </div>
        </section>
      ))}
    </>
  )
}
export function HistoryPage({ projects, history }: Props) {
  const [params, set] = useSearchParams(),
    [risk, filter] = useState(""),
    [q, search] = useState(""),
    [limit, more] = useState(25)
  const id = params.get("project") ?? ""
  const rows = history.filter(
    (r) =>
      (!id || r.projectId === id) &&
      (!risk || risk === r.summary.category) &&
      matches(r.name + " " + r.projectName, q),
  )
  return (
    <>
      <h1>Analysis History</h1>
      <div className="row filters">
        <input placeholder="Search history" onChange={(e) => search(e.target.value)} />
        <select aria-label="Project" value={id} onChange={(e) => set({ project: e.target.value })}>
          <option value="">All projects</option>
          {projects.map((p) => (
            <option value={p._id} key={p._id}>
              {p.name}
            </option>
          ))}
        </select>
        <select aria-label="Risk" onChange={(e) => filter(e.target.value)}>
          <option value="">All risk levels</option>
          {risks.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </div>
      <Records rows={rows.slice(0, limit)} actions />
      {rows.length > limit && <button onClick={() => more(limit + 25)}>More results</button>}
    </>
  )
}
export function Docs() {
  return (
    <>
      <h1>Documentation</h1>
      <section>
        <h2>Verify a CSV batch</h2>
        <p>
          Open <Link to="/quality">Data Quality</Link> and load the sample or profile your own file.
          Use Required to flag blank cells. Other checks skip blanks and report No values if the
          entire column is empty.
        </p>
        <p>
          Link a completed run before saving to create a manual recovery plan from a failed report.
          Reuse the rules on a corrected batch to confirm the fix.
        </p>
      </section>
      <section>
        <h2>Compare complete snapshots</h2>
        <p>
          Supply PostgreSQL CREATE TABLE statements with standard scalar types, defaults, primary,
          unique and foreign keys. Use public unless schema-qualified. ALTER, CHECK, arrays,
          partitions and custom types are unsupported.
        </p>
        <pre>CREATE TABLE customers (id INT PRIMARY KEY, name TEXT);</pre>
        <p>
          Use named SELECT queries with JOIN ON. CTEs, windows and nested queries require manual
          review. Wildcards depend on output shape.
        </p>
        <h2>Contracts</h2>
        <p>
          Use a JSON array of version 1 contracts. Column names are case sensitive. Rules include
          required, type, nullable, unique, primaryKey, minLengthCapacity, minPrecision and
          minScale. The wizard includes an example.
        </p>
        <h2>Interpretation</h2>
        <p>
          Risk prioritizes structural review. SchemaGuard only inspects declarations. Open the score
          calculation for details. Validate inferred renames with the schema owner.
        </p>
        <p>
          Reports store SQL and contracts in MongoDB. Keep your workspace cookie and export any
          reports you need to retain.
        </p>
      </section>
    </>
  )
}
