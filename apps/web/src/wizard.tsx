import { useState } from "react"
import { useSearchParams } from "react-router-dom"
import CodeMirror from "@uiw/react-codemirror"
import { sql, PostgreSQL } from "@codemirror/lang-sql"
import { Copy, Upload, Trash2, ArrowRight } from "lucide-react"
import { api, useReport, useWrite, type Project, type Analysis } from "./api.ts"
import { mb, bytes, submission, type ValidationCounts } from "../../../packages/shared/src/input.ts"
import { ProjectForm } from "./workspace.tsx"
const count = (n: number, word: string, plural = word + "s") => n + " " + (n === 1 ? word : plural)
const steps = ["Project", "Schemas", "Queries", "Contracts", "Review"]
const example = JSON.stringify(
  [
    {
      version: 1,
      name: "Customer analytics",
      table: "public.customers",
      columns: [{ name: "id", type: "INTEGER", required: true, nullable: false, unique: true }],
      allowAdditionalColumns: true,
    },
  ],
  null,
  2,
)
const extensions = [sql({ dialect: PostgreSQL })]
function Editor({ label, value, set }: { label: string; value: string; set: (v: string) => void }) {
  const [message, notify] = useState("")
  function change(text: string) {
    notify("")
    if (bytes(text) > mb) notify("Maximum 1 MiB")
    set(text)
  }
  return (
    <section className="editor">
      <div className="row">
        <h3 className="grow">{label}</h3>
        <span>{bytes(value)} B</span>
      </div>
      <CodeMirror
        aria-label={label}
        value={value}
        onChange={change}
        extensions={extensions}
        height="340px"
        theme="dark"
        placeholder="CREATE TABLE …"
      />
      <div className="row">
        <label className="btn">
          <Upload />
          Upload SQL
          <input
            className="sr-only"
            type="file"
            accept=".sql"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ""
              if (!f) return
              if (!/\.sql$/i.test(f.name) || f.size > mb)
                return notify("Choose a .sql file up to 1 MiB")
              try {
                change(await f.text())
              } catch {
                notify("Unable to read file")
              }
            }}
          />
        </label>
        <button
          onClick={() =>
            navigator.clipboard.writeText(value).then(
              () => notify("Copied"),
              () => notify("Copy failed"),
            )
          }
        >
          <Copy />
          Copy
        </button>
        <button onClick={() => confirm("Clear " + label + "?") && change("")}>Clear</button>
      </div>
      {message && <p role="status">{message}</p>}
    </section>
  )
}
export default function Wizard({ projects }: { projects: Project[] }) {
  const [params] = useSearchParams(),
    id = params.get("copy")
  const { data, error } = useReport(id)
  if (id && !data) return <p>{error?.message ?? "Loading inputs…"}</p>
  return (
    <Steps key={id ?? ""} projects={projects} saved={data} initial={params.get("project") ?? ""} />
  )
}
function Steps({
  projects,
  saved,
  initial,
}: {
  projects: Project[]
  saved?: Analysis
  initial: string
}) {
  const [step, go] = useState(0),
    [projectId, select] = useState(saved?.projectId || initial || projects[0]?._id || ""),
    [name, rename] = useState(saved ? ("Copy of " + saved.name).slice(0, 80) : ""),
    [create, toggle] = useState(!projects.length)
  const [old, left] = useState(saved?.inputs.existingSchemaSql ?? ""),
    [next, right] = useState(saved?.inputs.proposedSchemaSql ?? "")
  const [queries, update] = useState(
    () => saved?.inputs.queries.map((q) => ({ ...q, id: crypto.randomUUID() })) ?? [],
  )
  const [raw, edit] = useState(JSON.stringify(saved?.inputs.contracts ?? [], null, 2))
  const [error, fail] = useState(""),
    [loading, busy] = useState(false),
    [counts, setCounts] = useState<ValidationCounts[]>([])
  const write = useWrite()
  const project = projects.find((p) => p._id === projectId)
  const contractCount = (() => {
    try {
      return JSON.parse(raw).length
    } catch {
      return 0
    }
  })()
  async function advance() {
    fail("")
    busy(true)
    try {
      if (step === 0 && (!project || !name.trim()))
        throw Error("Select a project and enter an analysis name.")
      if (step === 1 && Math.max(bytes(old), bytes(next)) > mb)
        throw Error("Maximum 1 MiB per schema")
      if (step === 1)
        setCounts(
          await Promise.all(
            [old, next].map((sql, i) =>
              api<ValidationCounts>("/schemas/validate", { sql }).catch((e) => {
                throw Error((i ? "Proposed" : "Existing") + " schema · " + e.message)
              }),
            ),
          ),
        )
      if (step >= 2) {
        const data = submission.safeParse({
          projectId,
          name,
          existingSchemaSql: old,
          proposedSchemaSql: next,
          queries: queries.map(({ name, sql, description }) => ({ name, sql, description })),
          contracts: step < 3 ? [] : JSON.parse(raw),
        })
        if (!data.success)
          throw Error(data.error.issues.map((i) => i.path.join(".") + " " + i.message).join(" · "))
        if (bytes(JSON.stringify(data.data)) > 5 * mb) throw Error("Request exceeds 5 MiB")
        if (step === 4) {
          await write.mutateAsync({ path: "/analyses", body: data.data })
          return
        }
      }
      go(step + 1)
    } catch (e) {
      fail(e instanceof Error ? e.message : "Unable to continue")
    } finally {
      busy(false)
    }
  }
  return (
    <>
      <h1>New Analysis</h1>
      <p>
        PostgreSQL CREATE TABLE subset · SQL and contracts are saved with your report. Remove
        secrets and confidential records before submitting.
      </p>
      <div className="tabs">
        {steps.map((s, i) => (
          <span key={s} className={i === step ? "active" : ""}>
            {i + 1} {s}
          </span>
        ))}
      </div>
      {step === 0 &&
        (create ? (
          <ProjectForm
            done={(id) => {
              if (id) select(id)
              toggle(false)
            }}
          />
        ) : (
          <section>
            <label>
              Project
              <select value={projectId} onChange={(e) => select(e.target.value)}>
                <option value="">Choose project</option>
                {projects.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <button onClick={() => toggle(true)}>+ Create project</button>
            <label>
              Analysis name
              <input
                value={name}
                maxLength={80}
                placeholder="Release review"
                onChange={(e) => rename(e.target.value)}
              />
            </label>
          </section>
        ))}
      {step === 1 && (
        <div className="tiles">
          <Editor label="Existing Schema" value={old} set={left} />
          <Editor label="Proposed Schema" value={next} set={right} />
        </div>
      )}
      {step === 2 && (
        <>
          <p>
            Optional · Add consumer SELECT queries to trace downstream impact. Unsupported queries
            flag the report for review.
          </p>
          {queries.map((q, i) => (
            <section key={q.id}>
              {(["name", "description", "sql"] as const).map((k) => (
                <label key={k}>
                  {k === "sql" ? "SQL" : "Query " + k}
                  <textarea
                    rows={k === "sql" ? 4 : 1}
                    value={q[k]}
                    onChange={(e) =>
                      update(queries.map((t) => (t === q ? { ...t, [k]: e.target.value } : t)))
                    }
                  />
                </label>
              ))}
              <button onClick={() => update(queries.filter((_, n) => n !== i))}>
                <Trash2 />
                Remove query
              </button>
            </section>
          ))}
          {queries.length < 100 && (
            <button
              onClick={() =>
                update([
                  ...queries,
                  { id: crypto.randomUUID(), name: "", description: "", sql: "" },
                ])
              }
            >
              Add query
            </button>
          )}
        </>
      )}
      {step === 3 && (
        <section>
          <div className="row">
            <h3 className="grow">Optional contracts · JSON array</h3>
            <button
              onClick={() => {
                if (raw === "[]" || confirm("Replace contracts?")) edit(example)
              }}
            >
              Use example
            </button>
          </div>
          <textarea
            aria-label="Contracts"
            rows={15}
            value={raw}
            onChange={(e) => edit(e.target.value)}
          />
          <p>{count(contractCount, "contract")} · Use [] to skip contract checks.</p>
        </section>
      )}
      {step === 4 && (
        <section>
          <h2>{name}</h2>
          <p>{project?.name}</p>
          <div className="tiles">
            {counts.map((c, i) => (
              <section key={steps[i]}>
                <h3>{i ? "Proposed" : "Existing"} · Valid</h3>
                {count(c.tableCount, "table")} · {count(c.columnCount, "column")}
                {c.warnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </section>
            ))}
          </div>
          <p>
            {count(queries.length, "query", "queries")} · {count(contractCount, "contract")} ·
            Dependency warnings appear in the report.
          </p>
        </section>
      )}
      {error && <p role="alert">{error}</p>}
      {!(step === 0 && create) && (
        <div className="row">
          {step > 0 && (
            <button
              disabled={loading}
              onClick={() => {
                go(step - 1)
                fail("")
              }}
            >
              Back
            </button>
          )}
          <button className="primary ml-auto" disabled={loading} onClick={advance}>
            {loading
              ? "Processing…"
              : step === 4
                ? "Run Analysis"
                : step === 1
                  ? "Validate schemas"
                  : "Continue"}
            <ArrowRight />
          </button>
        </div>
      )}
    </>
  )
}
