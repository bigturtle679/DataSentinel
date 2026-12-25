import type { QualityJob, QualityResult } from "../../../packages/shared/src/quality.ts"
import { Worker } from "node:worker_threads"
import type { Report } from "../../../packages/analysis-engine/src/analysis.ts"
import type { Inputs, ValidationCounts } from "../../../packages/shared/src/input.ts"
import { Failure, hostedOrigin } from "./config.ts"
let busy = 0
export function runJob(input: string, timeout?: number): Promise<ValidationCounts>
export function runJob(input: Inputs, timeout?: number): Promise<Report>
export function runJob(input: QualityJob, timeout?: number): Promise<QualityResult>
export async function runJob(input: Inputs | QualityJob | string, timeout = 30000) {
  if (busy >= (hostedOrigin ? 1 : 4))
    throw new Failure(429, "BUSY", "Analysis slots busy. Retry shortly.")
  const worker = new Worker(
    new URL(import.meta.url.endsWith(".ts") ? "./worker.ts" : "./worker.js", import.meta.url),
    {
      workerData: input,
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: hostedOrigin ? 192 : 384 },
    },
  )
  busy++
  let timer: NodeJS.Timeout | undefined
  try {
    return await new Promise<Report | QualityResult | ValidationCounts>((resolve, reject) => {
      timer = setTimeout(
        () => reject(new Failure(504, "TIMEOUT", "Analysis timed out. Reduce input size.")),
        timeout,
      )
      worker.once("message", ({ data, error }) =>
        error
          ? reject(
              new Failure(
                422,
                error.field === "csv"
                  ? "INVALID_CSV"
                  : error.field === "contracts"
                    ? "INVALID_CONTRACT"
                    : "INVALID_SQL",
                error.reason,
                [error],
              ),
            )
          : resolve(data),
      )
      worker.once("error", reject)
      worker.once("exit", () => reject(new Failure(500, "WORKER_EXIT", "Analysis stopped.")))
    })
  } finally {
    clearTimeout(timer)
    await worker.terminate()
    busy--
  }
}
