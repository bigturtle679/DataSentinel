import { workerData, parentPort } from "node:worker_threads"
import { analyze } from "../../../packages/analysis-engine/src/analysis.ts"
import { snapshot, Invalid } from "../../../packages/analysis-engine/src/parser.ts"
async function perform() {
  if (typeof workerData !== "string") return analyze(workerData)
  const t = await snapshot(workerData)
  return {
    valid: true,
    tableCount: t.length,
    columnCount: t.reduce((s, x) => s + x.columns.length, 0),
    warnings: [],
  }
}
perform()
  .then((data) => parentPort?.postMessage({ data }))
  .catch((e) => {
    if (!(e instanceof Invalid)) throw e
    parentPort?.postMessage({
      error: { field: e.field, line: e.line, column: e.column, reason: e.message },
    })
  })
