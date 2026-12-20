import { useState } from "react"
import { ReactFlow, Controls, Background } from "@xyflow/react"
import { graphlib, layout } from "@dagrejs/dagre"
import "@xyflow/react/dist/style.css"
import { matches, type Analysis } from "./api.ts"
export default function Explorer({ r }: { r: Analysis }) {
  const [next, toggle] = useState(true),
    [filter, search] = useState(""),
    [selected, select] = useState("")
  const tables = next ? r.proposed : r.existing
  const results = tables.filter((t) => matches(t.name, filter))
  const focus = results.find((t) => t.name === selected) ?? results[0]
  if (!focus)
    return (
      <>
        <input aria-label="Search tables" value={filter} onChange={(e) => search(e.target.value)} />
        <p>No matching tables</p>
      </>
    )
  const links = tables.flatMap((t) => t.foreign.map((f) => ({ ...f, source: t.name })))
  const related = links.filter((f) => f.target === focus.name || f.source === focus.name)
  const connected = new Set(related.flatMap((f) => [f.target, f.source]))
  const visible =
    tables.length > 50
      ? [focus, ...tables.filter((t) => connected.has(t.name) && t !== focus).slice(0, 49)]
      : tables
  const graph = new graphlib.Graph().setGraph({ ranksep: 90 }).setDefaultEdgeLabel(() => ({}))
  visible.forEach((t) => graph.setNode(t.name, { width: 304, height: 65 + 24 * t.columns.length }))
  const edges = links
    .filter((f) => graph.hasNode(f.source) && graph.hasNode(f.target))
    .map((f, i) => {
      graph.setEdge(f.source, f.target)
      return {
        id: String(i),
        source: f.source,
        target: f.target,
        style: { stroke: related.includes(f) ? "#c084fc" : "#64748b", strokeWidth: 2 },
      }
    })
  layout(graph)
  const nodes = visible.map((t) => {
    const n = graph.node(t.name)
    const changes = r.changes.filter((c) => c.table === t.name)
    const status = changes.some((c) => c.type === "TABLE_ADDED")
      ? "Added"
      : changes.some((c) => c.type === "TABLE_REMOVED")
        ? "Removed"
        : changes.length
          ? "Modified"
          : ""
    return {
      id: t.name,
      position: { x: n.x - n.width / 2, y: n.y - n.height / 2 },
      style: {
        width: n.width,
        borderColor: t === focus ? "#38bdf8" : connected.has(t.name) ? "#c084fc" : "#334155",
      },
      data: {
        label: (
          <div className="entity">
            <b className={status}>
              {t.name} {status}
            </b>
            {t.columns.map((c) => (
              <code key={c.name} title={c.name}>
                {t.primary.includes(c.name) && "PK "}
                {t.unique.some((u) => u.includes(c.name)) && "UQ "}
                {t.foreign.some((f) => f.keys.includes(c.name)) && "FK "}
                {c.name} {c.type}
                {c.length
                  ? "(" + c.length + ")"
                  : c.precision
                    ? "(" + c.precision + "," + c.scale + ")"
                    : ""}{" "}
                {c.nullable ? "NULL" : "NN"}
              </code>
            ))}
          </div>
        ),
      },
    }
  })
  return (
    <>
      <div className="row filters">
        <button onClick={() => toggle(!next)}>{next ? "Proposed" : "Existing"} ⇄</button>
        <input
          placeholder="Search tables"
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label="Focus table"
          value={focus.name}
          onChange={(e) => select(e.target.value)}
        >
          {results.map((t) => (
            <option key={t.name}>{t.name}</option>
          ))}
        </select>
      </div>
      {tables.length > 50 && <p>Focused view · up to 49 neighbors</p>}
      <section style={{ height: 520 }}>
        <ReactFlow
          key={String(next) + filter + (tables.length > 50 ? focus.name : "")}
          forceColorMode="dark"
          nodes={nodes}
          edges={edges}
          onNodeClick={(_, node) => {
            search("")
            select(node.id)
          }}
          nodesDraggable={false}
          nodesConnectable={false}
          fitView
          minZoom={0.05}
        >
          <Background />
          <Controls showInteractive={false} />
        </ReactFlow>
      </section>
      <h3>
        {focus.name} · {related.length} relationships
      </h3>
      {related.map((f, i) => (
        <p key={i}>
          {f.source} ({f.keys.join(", ")}) → {f.target} ({f.refs.join(", ")})
        </p>
      ))}
      <details>
        <summary>Table definition</summary>
        <pre>{JSON.stringify(focus, null, 2)}</pre>
      </details>
    </>
  )
}
