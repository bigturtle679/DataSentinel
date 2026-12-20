import { ReactFlow, Background, Controls, Position } from "@xyflow/react"
import { graphlib, layout } from "@dagrejs/dagre"
import "@xyflow/react/dist/style.css"
import type { Analysis } from "./api.ts"
import { useState } from "react"
export default function Lineage({ r }: { r: Analysis }) {
  const [selected, select] = useState("")
  const focused = r.queryImpacts.length + r.existing.length > 50
  const queries = focused
    ? r.queryImpacts.filter((q) => q.id === (selected || r.queryImpacts[0].id))
    : r.queryImpacts
  const tables = [...new Set(queries.flatMap((q) => q.tables))].slice(0, 49)
  const graph = new graphlib.Graph()
    .setGraph({ rankdir: "LR", nodesep: 16, ranksep: 150 })
    .setDefaultEdgeLabel(() => ({}))
  const items = [
    ...tables.map((t) => ({ id: t, label: t, impact: false })),
    ...queries.map((q) => ({ id: q.id, label: q.name, impact: !!q.reasons.length })),
  ]
  items.forEach((t) => graph.setNode(t.id, { width: 230, height: 64 }))
  const edges = queries.flatMap((q) =>
    q.tables
      .filter((t) => tables.includes(t))
      .map((t) => {
        graph.setEdge(t, q.id)
        return {
          id: q.id + "-" + t,
          source: t,
          target: q.id,
          style: { stroke: q.reasons.length ? "#c084fc" : "#64748b", strokeWidth: 2 },
        }
      }),
  )
  layout(graph)
  const nodes = items.map((t) => {
    const n = graph.node(t.id)
    return {
      id: t.id,
      position: { x: n.x - 115, y: n.y - 32 },
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      style: { width: 230, borderColor: t.impact ? "#c084fc" : "#475569" },
      data: {
        label: (
          <div className="truncate" title={t.label}>
            {t.impact ? "Affected · " : ""}
            {t.label}
          </div>
        ),
      },
    }
  })
  return (
    <section>
      <h3>Source tables → consumers</h3>
      {focused && (
        <label>
          Focused query · first 49 sources
          <select value={selected} onChange={(e) => select(e.target.value)}>
            {r.queryImpacts.map((q) => (
              <option key={q.id} value={q.id}>
                {q.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div style={{ height: 440 }}>
        <ReactFlow
          key={selected}
          nodes={nodes}
          edges={edges}
          forceColorMode="dark"
          nodesConnectable={false}
          nodesDraggable={false}
          fitView
          minZoom={0.05}
        >
          <Background />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
    </section>
  )
}
