import { lazy, useState } from "react"
import { Link, useParams } from "react-router-dom"
import { Copy, AlertTriangle, ArrowRight } from "lucide-react"
import { PieChart, Pie, Tooltip } from "recharts"
import { useReport, date, matches, type Analysis } from "./api.ts"
import { ExportButton } from "./workspace.tsx"
const Lineage = lazy(() => import("./lineage.tsx"))
const Explorer = lazy(() => import("./explorer.tsx"))
const colors = { CRITICAL: "#fb7185", HIGH: "#fb923c", MEDIUM: "#facc15", LOW: "#34d399" }
const human = (s: string) => s.replaceAll("_", " ").toLowerCase()
const tabs = [
  "Summary",
  "Schema Changes",
  "Dependencies",
  "Data Contracts",
  "Schema Explorer",
  "Export",
]
type Item = Analysis["changes"][number]
function display(value: Item["before"]) {
  if (value === undefined) return "—"
  if (Array.isArray(value)) return value.join(", ") || "—"
  if (typeof value !== "object") return String(value)
  if ("columns" in value) return value.columns.length + " columns"
  if ("target" in value) return value.keys.join(", ") + " → " + value.target
  return (
    value.type +
    (value.length
      ? "(" + value.length + ")"
      : value.precision
        ? "(" + value.precision + ", " + value.scale + ")"
        : "") +
    (value.nullable ? "" : " NOT NULL")
  )
}
export function Changes({ r }: { r: Analysis }) {
  const [q, search] = useState(""),
    [severity, sev] = useState(""),
    [compatibility, compat] = useState(""),
    [table, filter] = useState(""),
    [sort, order] = useState("Severity"),
    [limit, more] = useState(30),
    [item, inspect] = useState<Item>()
  const rows = r.changes.filter(
    (c) =>
      (!severity || severity === c.severity) &&
      (!compatibility || compatibility === c.compatibility) &&
      (!table || table === c.table) &&
      matches([c.table, c.column, human(c.type), display(c.before), display(c.after)].join(" "), q),
  )
  const keys = Object.keys(colors)
  rows.sort((a, b) =>
    sort === "Impact"
      ? b.affectedQueryIds.length - a.affectedQueryIds.length
      : sort === "Table"
        ? a.table.localeCompare(b.table)
        : keys.indexOf(a.severity) - keys.indexOf(b.severity),
  )
  return (
    <>
      <div className="row filters">
        <input placeholder="Search changes" onChange={(e) => search(e.target.value)} />
        {(
          [
            ["severity", sev],
            ["compatibility", compat],
            ["table", filter],
          ] as const
        ).map(([k, set]) => (
          <select key={k} aria-label={k} onChange={(e) => set(e.target.value)}>
            <option value="">All · {k}</option>
            {(k === "severity" ? keys : [...new Set(r.changes.map((c) => c[k]))]).map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        ))}
        <select aria-label="Sort" onChange={(e) => order(e.target.value)}>
          {["Severity", "Table", "Impact"].map((s) => (
            <option key={s} value={s}>
              Sort by {s}
            </option>
          ))}
        </select>
      </div>
      <section className="scroll">
        <table>
          <thead>
            <tr>
              {[
                "Severity",
                "Change",
                "Object",
                "Previous",
                "Proposed",
                "Compatibility",
                "Impact",
                "",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((c) => (
              <tr key={c.id}>
                <td className={c.severity}>{c.severity}</td>
                <td>{human(c.type)}</td>
                <td>
                  <code>
                    {c.table}
                    {c.column && "." + c.column}
                  </code>
                </td>
                <td>{display(c.before)}</td>
                <td>{display(c.after)}</td>
                <td>{human(c.compatibility)}</td>
                <td>{c.affectedQueryIds.length}</td>
                <td>
                  <button onClick={() => inspect(c)}>Details</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p>No matching changes.</p>}
        {rows.length > limit && <button onClick={() => more(limit + 30)}>More changes</button>}
      </section>
      {item && (
        <dialog
          ref={(node) => {
            node?.showModal()
          }}
          onClose={() => inspect(undefined)}
        >
          <button className="float-right" onClick={() => inspect(undefined)}>
            Close
          </button>
          <h2>{human(item.type)}</h2>
          <code>
            {item.table} {item.column}
          </code>
          <p>{item.reason}</p>
          <h3>Migration</h3>
          <p>{item.recommendation}</p>
          <h3>Affected queries</h3>
          <p>
            {r.queryImpacts
              .filter((q) => item.affectedQueryIds.includes(q.id))
              .map((q) => q.name)
              .join(", ") || "None identified"}
          </p>
          {r.contractResults
            .flatMap((c) => c.violations)
            .filter(
              (v) =>
                v.state !== "Resolved" &&
                v.table === item.table &&
                (!item.column || item.column === v.column),
            )
            .map((v, i) => (
              <p key={i}>
                {v.name} · {v.explanation}
              </p>
            ))}
          {(["before", "after"] as const).map((k) => (
            <div key={k}>
              <h3>{k}</h3>
              <pre>{JSON.stringify(item[k], null, 2) ?? "Absent"}</pre>
            </div>
          ))}
        </dialog>
      )}
    </>
  )
}
export function Summary({ r, select }: { r: Analysis; select: (n: number) => void }) {
  const s = r.summary
  const data = Object.entries(colors).map(([name, fill]) => ({
    name,
    fill,
    value: s.counts[name as keyof typeof colors],
  }))
  return (
    <>
      <div className="tiles summary">
        <section>
          <small>Deployment review</small>
          <div className="row">
            <strong className={s.category}>
              {s.risk}
              <em>/100</em>
            </strong>
            <div>
              <h2>{s.verdict}</h2>
              <p>
                {s.category} · {s.complete ? "Analysis complete" : "Incomplete analysis"}
              </p>
            </div>
          </div>
          <details>
            <summary>Risk calculation</summary>
            <p>
              Maximum base from critical 80, high 55, medium 25 or low 5. Additional critical +5
              (cap 10), high +2 (cap 8), medium +1 (cap 5), affected queries +2 each (cap 10).
            </p>
            <code>
              {Object.entries(s.points)
                .map(([k, v]) => k + " " + v)
                .join(" + ")}{" "}
              → {s.risk} (cap 100)
            </code>
          </details>
        </section>
        {!!(s.total + s.violations) && (
          <section>
            <small>Findings by severity</small>
            <div className="row">
              <PieChart width={146} height={146}>
                <Pie
                  data={data}
                  dataKey="value"
                  innerRadius={46}
                  outerRadius={66}
                  stroke="#111926"
                  isAnimationActive={false}
                />
                <Tooltip />
              </PieChart>
              <div className="grow">
                {data.map((d) => (
                  <div key={d.name} className="legend">
                    <i style={{ background: d.fill }} />
                    {human(d.name)}
                    <b className="ml-auto">{d.value}</b>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}
      </div>
      <div className="tiles">
        {[
          ["Structural changes", s.total, 1],
          ["Breaking changes", s.breaking, 1],
          ["Affected queries", s.affected, 2],
          ["Contract violations", s.violations, 3],
        ].map(([k, v, i]) => (
          <button key={k} className="metric" onClick={() => select(Number(i))}>
            {k}
            <b>
              {v}
              <ArrowRight />
            </b>
          </button>
        ))}
      </div>
      {r.renames.length > 0 && (
        <section>
          <h3>Possible column renames</h3>
          {r.renames.map((x) => (
            <p key={x.removal + x.addition}>
              <code>
                {x.table}.{x.from} → {x.to}
              </code>{" "}
              · {x.score}% similarity · {x.score >= 85 ? "strong" : "possible"} candidate
            </p>
          ))}
          <p>Confirm with the schema owner. Removal and addition remain separate findings.</p>
        </section>
      )}
      <p>
        Static review only. No SQL was executed and no records were inspected. Risk indicates review
        priority.
      </p>
    </>
  )
}
export function Contracts({ r }: { r: Analysis }) {
  return (
    <>
      {!r.contractResults.length && <p>No contracts supplied.</p>}
      {r.contractResults.map((c) => (
        <section key={c.name}>
          <div className="row">
            <h3 className="grow">{c.name}</h3>
            {c.before} → <b className={c.status === "FAIL" ? "Critical" : "Low"}>{c.status}</b>
          </div>
          <code>{c.table}</code>
          {c.violations.map((v, i) => (
            <div key={i}>
              <h3>
                {v.state} · {v.severity} · {v.column}
              </h3>
              <p>
                {v.explanation}. {v.state !== "Resolved" && v.recommendation}
              </p>
            </div>
          ))}
        </section>
      ))}
    </>
  )
}
export default function Report() {
  const { id } = useParams(),
    { data: r, error } = useReport(id ?? null)
  const [tab, select] = useState(0)
  if (!r) return <p>{error?.message ?? "Loading report…"}</p>
  return (
    <>
      <div className="row">
        <div className="grow">
          <h1>{r.name}</h1>
          <p>
            {r.projectName} · {date(r.createdAt)}
          </p>
        </div>
        <Link className="btn" to={"/analyses/new?copy=" + id}>
          <Copy />
          Duplicate
        </Link>
        <ExportButton id={r._id} />
      </div>
      <div className="tabs">
        {tabs.map((t, i) => (
          <button key={t} className={tab === i ? "active" : ""} onClick={() => select(i)}>
            {t}
          </button>
        ))}
      </div>
      {r.warnings.map((w, i) => (
        <p role="alert" key={i}>
          <AlertTriangle /> {w}
        </p>
      ))}
      {tab === 0 && <Summary r={r} select={select} />}
      {tab === 1 && (
        <>
          <Changes r={r} />
          <details>
            <summary>Compare source SQL</summary>
            <div className="tiles">
              <pre>{r.inputs.existingSchemaSql}</pre>
              <pre>{r.inputs.proposedSchemaSql}</pre>
            </div>
          </details>
        </>
      )}
      {tab === 2 && r.queryImpacts.length > 0 && <Lineage r={r} />}
      {tab === 2 &&
        (!r.queryImpacts.length ? (
          <p>No queries supplied.</p>
        ) : (
          r.queryImpacts.map((q, i) => (
            <section key={q.id}>
              <div className="row">
                <h3 className="grow">{q.name}</h3>
                <b
                  className={
                    q.status === "BROKEN_REFERENCE"
                      ? "Critical"
                      : q.status === "UNCHANGED"
                        ? "Low"
                        : "High"
                  }
                >
                  {human(q.status)}
                </b>
              </div>
              <p>{r.inputs.queries[i].description}</p>
              <pre>{r.inputs.queries[i].sql}</pre>
              <code>
                {[...q.tables, ...q.columns, ...q.wildcards.map((w) => w + ".*")].join(" · ")}
              </code>
              {[...q.unresolved, ...q.reasons].map((s, i) => (
                <p key={i}>{s}</p>
              ))}
            </section>
          ))
        ))}
      {tab === 3 && <Contracts r={r} />}
      {tab === 4 && <Explorer r={r} />}
      {tab === 5 && (
        <section>
          <h2>Report export</h2>
          <p>
            JSON includes original SQL, contracts, queries and all computed findings. Review
            sensitive content before sharing.
          </p>
          <div className="row">
            <ExportButton id={r._id} />
            <button onClick={() => window.print()}>Print report</button>
          </div>
          <article className="printonly">
            <h2>
              {r.summary.verdict} · {r.summary.risk}/100
            </h2>
            <p>
              {r.summary.total} changes · {r.summary.affected} affected queries ·{" "}
              {r.summary.violations} contract violations
            </p>
            {r.changes.map((c) => (
              <section key={c.id}>
                <h3>
                  {c.severity} · {human(c.type)} · {c.table} {c.column}
                </h3>
                <code>
                  {display(c.before)} → {display(c.after)}
                </code>
                <p>
                  {c.reason} {c.recommendation}
                </p>
              </section>
            ))}
            {r.queryImpacts.map((q) => (
              <p key={q.id}>
                {q.name} · {q.status} · {q.reasons.join(", ")}
              </p>
            ))}
            <Contracts r={r} />
          </article>
          <p>
            Engine {r.engineVersion} · Rules {r.rulesVersion}
          </p>
        </section>
      )}
    </>
  )
}
