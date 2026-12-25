import { checkQuality, CsvError } from "../../../packages/analysis-engine/src/quality.ts"
import type { Inputs } from "../../../packages/shared/src/input.ts"
import type { QualityJob } from "../../../packages/shared/src/quality.ts"
import { analyze } from "../../../packages/analysis-engine/src/analysis.ts"
import { snapshot, Invalid } from "../../../packages/analysis-engine/src/parser.ts"
async function perform(workerData: Inputs | QualityJob | string) {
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
process.on("message", (input: Inputs | QualityJob | string) => {
  void perform(input)
    .then((data) => process.send?.({ data }))
    .catch((e) => {
      if (e instanceof CsvError)
        return process.send?.({ error: { field: "csv", reason: e.message } })
      if (!(e instanceof Invalid)) throw e
      process.send?.({
        error: { field: e.field, line: e.line, column: e.column, reason: e.message },
      })
    })
})
