import type { Change } from "./compare.ts"
import type { Column } from "./parser.ts"
function similarity(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (const x of a) {
    const next = [row[0] + 1]
    for (let i = 0; i < b.length; i++)
      next.push(Math.min(row[i] + Number(x !== b[i]), row[i + 1] + 1, next[i] + 1))
    row = next
  }
  return 1 - row[b.length] / Math.max(a.length, b.length)
}
export function suggestions(changes: Change[]) {
  const added = changes.filter((c) => c.type === "COLUMN_ADDED")
  let budget = 20000
  return changes
    .filter((c) => c.type === "COLUMN_REMOVED")
    .flatMap((c) => {
      const a = c.before as Column
      const candidates = added
        .filter((d) => d.table === c.table && budget-- > 0)
        .map((d) => {
          const b = d.after as Column
          const score = Math.round(
            35 * similarity(a.name, b.name) +
              30 * Number(a.type === b.type) +
              10 * Number(a.nullable === b.nullable) +
              10 * Number(a.default === b.default) +
              15 / (1 + Math.abs(a.position - b.position)),
          )
          return { table: c.table, from: a.name, to: b.name, removal: c.id, addition: d.id, score }
        })
        .sort((a, b) => b.score - a.score)
      return candidates.filter((x) => x.score >= 70 && x.score >= candidates[0].score - 5)
    })
}
