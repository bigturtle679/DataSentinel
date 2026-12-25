import { checkQuality, CsvError } from "../../../packages/analysis-engine/src/quality.ts"
import { workerData, parentPort } from "node:worker_threads"
import { analyze } from "../../../packages/analysis-engine/src/analysis.ts"
import { snapshot, Invalid } from "../../../packages/analysis-engine/src/parser.ts"
async function perform() {
  if (typeof workerData !== "string")
    return "csv" in workerData ? checkQuality(workerData) : analyze(workerData)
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
    if (e instanceof CsvError)
      return parentPort?.postMessage({ error: { field: "csv", reason: e.message } })
    if (!(e instanceof Invalid)) throw e
    parentPort?.postMessage({
      error: { field: e.field, line: e.line, column: e.column, reason: e.message },
    })
  })
