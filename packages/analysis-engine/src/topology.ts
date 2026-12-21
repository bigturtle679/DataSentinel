import type { Edge } from "../../shared/src/recovery.ts"
export class PlanningError extends Error {}
// Kahn's algorithm orders every input before its consumers, even at fan-in joins.
export function topology(ids: string[], edges: Edge[], root?: string) {
  const parents = new Map(ids.map((id) => [id, new Set<string>()]))
  const children = new Map(ids.map((id) => [id, new Set<string>()]))
  for (const { source, target } of edges) {
    const incoming = parents.get(target),
      outgoing = children.get(source)
    if (!incoming || !outgoing) throw new PlanningError("Select pipelines from this project.")
    if (incoming.has(source)) throw new PlanningError("Dependency already exists.")
    incoming.add(source)
    outgoing.add(target)
  }
  const degree = new Map([...parents].map(([key, set]) => [key, set.size]))
  const order = ids.filter((id) => !degree.get(id))
  const stages = new Map<string, number>()
  if (root) stages.set(root, 0)
  for (const id of order) {
    for (const next of children.get(id) ?? []) {
      const count = (degree.get(next) ?? 0) - 1
      degree.set(next, count)
      if (!count) order.push(next)
      const stage = stages.get(id)
      if (stage !== undefined) stages.set(next, Math.max(stage + 1, stages.get(next) ?? 0))
    }
  }
  if (order.length !== ids.length)
    throw new PlanningError("Circular dependency. Remove the loop before saving.")
  return { parents, stages }
}
