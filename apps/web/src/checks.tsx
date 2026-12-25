import { useState } from "react"
import { useMutation } from "@tanstack/react-query"
import { api, useMonitors } from "./api.ts"
import {
  rulesInput,
  type Rule,
  type QualityResult,
  type QualityReport,
} from "../../../packages/shared/src/quality.ts"
const kinds = {
  required: "Required",
  unique: "Unique",
  date: "Date (YYYY-MM-DD)",
  range: "Numeric range",
  allowed: "Allowed values",
}
export function describeRule(r: Rule) {
  if (r.kind === "range")
    return (
      "Number" +
      (r.min === undefined ? "" : " ≥ " + r.min) +
      (r.max === undefined ? "" : " ≤ " + r.max)
    )
  return r.kind === "allowed"
    ? "One of " + r.values.map((v) => JSON.stringify(v)).join(", ")
    : kinds[r.kind]
}
export function Profiles({ result }: { result: QualityResult }) {
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            <th>Column</th>
            <th>Missing</th>
            <th>Distinct values</th>
            <th>Completeness</th>
          </tr>
        </thead>
        <tbody>
          {result.profiles.map((p) => (
            <tr key={p.column}>
              <td>{p.column}</td>
              <td>{p.missing}</td>
              <td>{p.distinct}</td>
              <td>{(((result.rows - p.missing) * 100) / result.rows).toFixed(2)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
function AddRule({
  profile,
  rules,
  setRules,
}: {
  profile: QualityResult
  rules: Rule[]
  setRules: (r: Rule[]) => void
}) {
  const [kind, choose] = useState<Rule["kind"]>("required")
  const [error, warn] = useState("")
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const number = (key: string) => (f.get(key) ? Number(f.get(key)) : undefined)
        const next = rulesInput.safeParse([
          ...rules,
          {
            column: f.get("column"),
            kind,
            ...(kind === "range"
              ? { min: number("min"), max: number("max") }
              : kind === "allowed"
                ? {
                    values: String(f.get("values"))
                      .split("\n")
                      .map((v) => v.trim())
                      .filter(Boolean),
                  }
                : {}),
          },
        ])
        if (!next.success) return warn(next.error.issues[0].message)
        warn("")
        setRules(next.data)
      }}
    >
      <h2>Add a rule</h2>
      <p>Only Required checks blanks. Other rules skip them. Use up to 50 rules.</p>
      <div className="row">
        <label className="grow">
          Column
          <select name="column">
            {profile.profiles.map((p) => (
              <option key={p.column} value={p.column}>
                {p.column}
              </option>
            ))}
          </select>
        </label>
        <label className="grow">
          Check type
          <select value={kind} onChange={(e) => choose(e.target.value as Rule["kind"])}>
            {Object.entries(kinds).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      {kind === "range" && (
        <div className="row">
          {["min", "max"].map((k) => (
            <label key={k} className="grow">
              {k === "min" ? "Minimum" : "Maximum"} (optional)
              <input type="number" name={k} step="any" />
            </label>
          ))}
        </div>
      )}
      {kind === "allowed" && (
        <label>
          Accepted values, one per line
          <textarea name="values" required rows={3} />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      <button disabled={rules.length >= 50}>Add rule</button>
    </form>
  )
}
const example =
  "order_id,amount,status,ordered_on\nA101,42,paid,2026-02-01\nA102,-5,paid,2026-02-02\nA102,30,pending,2026-02-03\nA104,,unknown,2026-02-30\nA105,79,paid,2026-02-05"
const defaults: Rule[] = [
  { column: "order_id", kind: "unique" },
  { column: "amount", kind: "required" },
  { column: "amount", kind: "range", min: 0 },
  { column: "status", kind: "allowed", values: ["paid", "pending"] },
  { column: "ordered_on", kind: "date" },
]
export function Editor({
  project,
  seed,
  open,
}: {
  project: string
  seed?: QualityReport
  open: (id: string) => void
}) {
  const monitors = useMonitors()
  const runs =
    monitors.data
      ?.filter((p) => p.projectId === project)
      .flatMap((p) =>
        p.runs
          .filter((r) => r.status !== "running")
          .map((r) => ({
            value: p._id + ":" + r.runId,
            label: p.name + " · " + r.runId,
            link: { pipelineId: p._id, runId: r.runId },
          })),
      ) ?? []
  const [selection, select] = useState("")
  const [name, rename] = useState(seed?.name ?? "")
  const [rules, setRules] = useState<Rule[]>(seed?.checks.map((c) => c.rule) ?? [])
  const [csv, change] = useState("")
  const profile = useMutation({
    gcTime: 0,
    mutationFn: async (input: string | File) => {
      let text: string
      if (typeof input === "string") text = input
      else {
        if (input.size > 1048576) throw Error("Choose a file up to 1 MiB.")
        text = new TextDecoder("utf-8", { fatal: true }).decode(await input.arrayBuffer())
        change(text)
      }
      return api<QualityResult>("/quality/profile", { csv: text })
    },
  })
  const save = useMutation({
    gcTime: 0,
    mutationFn: () =>
      api<{ _id: string }>("/quality", {
        name,
        projectId: project,
        csv,
        rules,
        link: runs.find((r) => r.value === selection)?.link,
      }),
    onSuccess: (r) => open(r._id),
  })
  const busy = profile.isPending || save.isPending
  const error = profile.error ?? save.error ?? monitors.error
  const result = profile.data
  return (
    <fieldset disabled={busy}>
      <section>
        <div className="row">
          <h2 className="grow">CSV input</h2>
          <button
            onClick={() => {
              change(example)
              rename("February orders")
              setRules(defaults)
              save.reset()
              select("")
              profile.mutate(example)
            }}
          >
            Load sample
          </button>
        </div>
        <p>
          Paste or select a UTF-8 CSV with headers, up to 1 MiB and 10,000 records. The server
          processes rows in memory. Reports store column names, rules and results.
        </p>
        <label>
          Choose CSV
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) {
                change("")
                save.reset()
                profile.mutate(file)
              }
              e.target.value = ""
            }}
          />
        </label>
        <textarea
          aria-label="CSV data"
          rows={6}
          placeholder="order_id,amount"
          value={csv}
          onChange={(e) => {
            change(e.target.value)
            profile.reset()
            save.reset()
          }}
        />
        <button disabled={!csv.trim()} onClick={() => profile.mutate(csv)}>
          {profile.isPending ? "Reading…" : "Profile CSV"}
        </button>
        {result && (
          <>
            <h3>
              {result.rows} {result.rows === 1 ? "record" : "records"} · {result.profiles.length}{" "}
              {result.profiles.length === 1 ? "column" : "columns"}
            </h3>
            <Profiles result={result} />
          </>
        )}
      </section>
      {result && <AddRule profile={result} rules={rules} setRules={setRules} />}
      {(rules.length > 0 || result) && (
        <section>
          <h2>Rules ({rules.length})</h2>
          {rules.map((r, i) => (
            <div className="row" key={r.column + ":" + r.kind}>
              <strong>{r.column}</strong>
              <span className="grow">{describeRule(r)}</span>
              <button onClick={() => setRules(rules.filter((_, j) => j !== i))}>Remove</button>
            </div>
          ))}
          <div className="row">
            <label className="grow">
              Report name
              <input maxLength={80} value={name} onChange={(e) => rename(e.target.value)} />
            </label>
            <label className="grow">
              Completed run
              <select value={selection} onChange={(e) => select(e.target.value)}>
                <option value="">No pipeline link</option>
                {selection && !runs.some((r) => r.value === selection) && (
                  <option value={selection} disabled>
                    Run unavailable. Choose another run.
                  </option>
                )}
                {runs.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button
            className="primary"
            disabled={
              !result ||
              !name.trim() ||
              !rules.length ||
              (!!selection && !runs.some((r) => r.value === selection))
            }
            onClick={() => save.mutate()}
          >
            {save.isPending ? "Checking…" : "Run checks and save"}
          </button>
        </section>
      )}
      {error && <p role="alert">{error.message}</p>}
    </fieldset>
  )
}
