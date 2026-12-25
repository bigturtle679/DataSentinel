import type { QualityJob, QualityResult } from "../../../packages/shared/src/quality.ts"
import { fork } from "node:child_process"
import type { Invalid } from "../../../packages/analysis-engine/src/parser.ts"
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
  // Keep the parser on baseline WebAssembly compilation. Optimizing large
  // generated SQL parser functions can exceed a 512 MiB host after the job returns.
  // Isolate these V8 flags and the job heap from the web server.
  const worker = fork(
    new URL(import.meta.url.endsWith(".ts") ? "./worker.ts" : "./worker.js", import.meta.url),
    {
      execArgv: [
        "--no-wasm-tier-up",
        "--no-wasm-dynamic-tiering",
        "--wasm-num-compilation-tasks=1",
        "--max-old-space-size=" + (hostedOrigin ? 192 : 384),
      ],
      env: {},
      serialization: "advanced",
      stdio: ["ignore", "ignore", "ignore", "ipc"],
    },
  )
  const closed = new Promise<void>((resolve) => worker.once("close", () => resolve()))
  busy++
  let timer: NodeJS.Timeout | undefined
  try {
    return await new Promise<Report | QualityResult | ValidationCounts>((resolve, reject) => {
      timer = setTimeout(
        () => reject(new Failure(504, "TIMEOUT", "Analysis timed out. Reduce input size.")),
        timeout,
      )
      worker.once(
        "message",
        ({
          data,
          error,
        }: {
          data: Report | QualityResult | ValidationCounts
          error?: Pick<Invalid, "field" | "line" | "column"> & { reason: string }
        }) =>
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
      worker.send(input, (err) => {
        if (err) reject(err)
      })
      worker.once("exit", () => reject(new Failure(500, "WORKER_EXIT", "Analysis stopped.")))
    })
  } finally {
    clearTimeout(timer)
    worker.kill("SIGKILL")
    await closed
    busy--
  }
}
